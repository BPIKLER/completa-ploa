"""API pública somente leitura, limitada a versões ativadas pelo operador."""
from dataclasses import asdict
from hashlib import sha256
import json
import os
from typing import Annotated

import duckdb
from fastapi import FastAPI, HTTPException, Path, Query, Request, Response
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler

from ploa.adapters.analytics.catalog import Catalog, CatalogError
from ploa.adapters.analytics.engine import AnalyticsEngine
from ploa.adapters.analytics.publications import PublicationNotFound, PublicationRegistry, scope_key
from ploa.adapters.analytics.result_cache import CacheBusy
from ploa.adapters.cache import BoundedTTLCache
from ploa.adapters.fixtures import FIXTURE, SyntheticBudgetReader
from ploa.adapters.http_models import (FederalOverview, FederalExplore, FederalOptions, StateFunctionReport, StateNatureReport, PublicationList, PublicPublication, RreoCells, StateCoverage, StateComparisonResult, StateHistoryResult, Status)
from ploa.adapters.rate_limit import RateLimiter
from ploa.adapters.sources.siconfi import ANNEX, STATES
from ploa.adapters.analytics.classifications import explore, search_options
from ploa.domain.classifications import DIMENSIONS, valid_code
from ploa.adapters.sources.contracts import STAGE_COLUMNS
from ploa.application.overview import Overview, budget_overview
from ploa.application.state_comparison import StateComparison

Year = Annotated[int, Path(ge=2000,le=2200)]
Version = Annotated[str | None, Query(pattern=r"^[A-Za-z0-9_-]{1,160}$")]
Limit = Annotated[int, Query(ge=1,le=200)]
Offset = Annotated[int, Query(ge=0,le=100000)]


def cached_response(request: Request, payload, *, cacheable: bool, explicit=False):
    body=json.dumps(payload,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()
    if not cacheable:
        return Response(content=body,media_type="application/json",headers={"Cache-Control":"no-store"})
    etag='"'+sha256(body).hexdigest()+'"'
    control="public, max-age=3600, s-maxage=3600" if explicit else "public, max-age=60, s-maxage=300"
    headers={"ETag":etag,"Cache-Control":control}
    supplied=request.headers.get("if-none-match","")
    if any(tag.strip().removeprefix("W/") in (etag,"*") for tag in supplied.split(",")):
        return Response(status_code=304,headers=headers)
    return Response(content=body,media_type="application/json",headers=headers)


def _render(request,model,data,*,cacheable,explicit=False):
    payload=model.model_validate(data).model_dump(mode="json")
    return cached_response(request,payload,cacheable=cacheable,explicit=explicit)


def create_app(*,catalog_root=None,allow_synthetic=False,limiter=None):
    app=FastAPI(title="Completa/PLOA",version="0.3.0")
    fixture_cache=BoundedTTLCache[Overview](max_entries=16,ttl_seconds=300)
    limiter=limiter if limiter is not None else RateLimiter()
    registry=engine=comparisons=None
    if catalog_root is not None:
        try:
            catalog=Catalog(catalog_root,create=False)
            registry=PublicationRegistry(catalog)
            engine=AnalyticsEngine(catalog)
            comparisons=StateComparison(registry,engine)
        except CatalogError:
            pass  # healthz permanece disponível; dados falham de forma fechada.

    app.state.analytics_engine = engine  # Instrumentação interna; nenhuma rota pública de métricas.

    @app.middleware("http")
    async def public_limit(request,call_next):
        if request.url.path.startswith("/api/v1/"):
            client=request.client.host if request.client else "unknown"
            retry=limiter.check(client)
            if retry is not None:
                return JSONResponse({"detail":"Limite temporário de consultas"},
                                    status_code=429,headers={"Retry-After":str(retry),"Cache-Control":"no-store"})
        response=await call_next(request)
        if response.status_code>=400:
            response.headers["Cache-Control"]="no-store"
        return response

    @app.exception_handler(PublicationNotFound)
    async def missing(request,error):
        return JSONResponse({"detail":"Publicação não encontrada"},status_code=404,headers={"Cache-Control":"no-store"})

    @app.exception_handler(CatalogError)
    @app.exception_handler(duckdb.Error)
    async def unavailable(request,error):
        return JSONResponse({"detail":"Dados temporariamente indisponíveis"},status_code=503,headers={"Cache-Control":"no-store"})

    @app.exception_handler(CacheBusy)
    @app.exception_handler(TimeoutError)
    async def busy(request,error):
        return JSONResponse({"detail":"Motor analítico ocupado"},status_code=503,
                            headers={"Retry-After":"2","Cache-Control":"no-store"})

    @app.exception_handler(RequestValidationError)
    async def validation(request,error):
        response=await request_validation_exception_handler(request,error)
        response.headers["Cache-Control"]="no-store"
        return response

    def require_registry():
        if registry is None:
            raise HTTPException(503,"Catálogo de dados não configurado ou indisponível")
        return registry

    def annotate(result,info):
        return {**result,"status":"published","synthetic":info["synthetic"],"published_at":info["published_at"],
                "provenance":"/api/v1/publications/"+info["version"]}

    @app.get("/healthz")
    def health():
        return {"status":"ok"}

    @app.get("/api/v1/fixtures/overview")
    def fixture_overview(response: Response):
        key=(FIXTURE,"overview-v1")
        result=fixture_cache.get(key)
        if result is None:
            result=budget_overview(SyntheticBudgetReader(),FIXTURE)
            fixture_cache.set(key,result)
        response.headers["Cache-Control"]="no-store"
        return {"synthetic":True,"publication":asdict(result.publication),
                "amounts_brl":{name:format(amount,"f") if amount is not None else None for name,amount in result.amounts}}

    @app.get("/api/v1/status",response_model=Status)
    def status(request: Request):
        data={"status":"not_configured","active_publications":0,"last_publication_at":None} if registry is None else registry.status(allow_synthetic=allow_synthetic)
        return _render(request,Status,data,cacheable=registry is not None and not allow_synthetic)

    @app.get("/api/v1/publications",response_model=PublicationList)
    def publications(request: Request,limit:Limit=50,offset:Offset=0):
        data={"total":0,"limit":limit,"offset":offset,"items":[]} if registry is None else registry.list(limit=limit,offset=offset,allow_synthetic=allow_synthetic)
        return _render(request,PublicationList,data,cacheable=registry is not None and not allow_synthetic)

    @app.get("/api/v1/publications/{version_id}",response_model=PublicPublication)
    def publication(request: Request,version_id:Annotated[str,Path(pattern=r"^[A-Za-z0-9_-]{1,160}$")]):
        info=require_registry().resolve(version=version_id,allow_synthetic=allow_synthetic)
        # Active flag changes when a later version is published, even for an explicit version.
        return _render(request,PublicPublication,info,cacheable=not info["synthetic"],explicit=False)

    @app.get("/api/v1/federal/{year}/overview",response_model=FederalOverview)
    def federal(request:Request,year:Year,version:Version=None,
                function:Annotated[str|None,Query(pattern=r"^[0-9]{2}$")]=None):
        info=require_registry().resolve(scope=scope_key("SIOP","BR",year),version=version,allow_synthetic=allow_synthetic)
        result=engine.siop(info["version"],function=function)
        return _render(request,FederalOverview,annotate(result,info),cacheable=not info["synthetic"],explicit=version is not None)

    @app.get("/api/v1/federal/{year}/explore",response_model=FederalExplore)
    def federal_explore(request:Request,year:Year,version:Version=None,
                        group_by:str="function",stage:str="paid",
                        limit:Annotated[int,Query(ge=1,le=100)]=50,offset:Offset=0):
        allowed=set(DIMENSIONS)|{"version","group_by","stage","limit","offset"}
        params=request.query_params
        if any(key not in allowed or len(params.getlist(key))!=1 for key in params):
            raise HTTPException(422,"Parâmetro inválido ou duplicado")
        filters={key:params[key] for key in DIMENSIONS if key in params}
        if group_by not in DIMENSIONS or stage not in STAGE_COLUMNS or not all(map(valid_code,filters.values())):
            raise HTTPException(422,"Classificação ou medida inválida")
        info=require_registry().resolve(scope=scope_key("SIOP","BR",year),version=version,allow_synthetic=allow_synthetic)
        try:
            result=explore(engine,info["version"],filters=filters,group_by=group_by,stage=stage,limit=limit,offset=offset)
        except ValueError as error:
            raise HTTPException(422,str(error)) from error
        return _render(request,FederalExplore,annotate(result,info),cacheable=not info["synthetic"],explicit=version is not None)

    @app.get("/api/v1/federal/{year}/options",response_model=FederalOptions)
    def federal_options(request:Request,year:Year,dimension:str,term:Annotated[str,Query(min_length=2,max_length=80)],version:Version=None):
        params=request.query_params
        if any(k not in set(DIMENSIONS)|{"version","dimension","term"} or len(params.getlist(k))!=1 for k in params):
            raise HTTPException(422,"Parâmetro inválido ou duplicado")
        filters={key:params[key] for key in DIMENSIONS if key in params}
        if dimension not in DIMENSIONS or not all(map(valid_code,filters.values())):
            raise HTTPException(422,"Classificação inválida")
        info=require_registry().resolve(scope=scope_key("SIOP","BR",year),version=version,allow_synthetic=allow_synthetic)
        try:result=search_options(engine,info["version"],dimension=dimension,term=term,filters=filters)
        except ValueError as error:raise HTTPException(422,str(error)) from error
        return _render(request,FederalOptions,result,cacheable=not info["synthetic"],explicit=version is not None)

    @app.get("/api/v1/states/{year}/rreo/{period}/coverage",response_model=StateCoverage)
    def state_coverage(request:Request,year:Year,period:Annotated[int,Path(ge=1,le=6)]):
        data=require_registry().state_coverage(year,period,allow_synthetic=allow_synthetic)
        return _render(request,StateCoverage,data,cacheable=not allow_synthetic)

    @app.get("/api/v1/states/{year}/rreo/{period}/comparison",response_model=StateComparisonResult)
    def comparison(request:Request,year:Year,period:Annotated[int,Path(ge=1,le=6)]):
        require_registry()
        data=comparisons.comparison(year,period,allow_synthetic=allow_synthetic)
        return _render(request,StateComparisonResult,data,cacheable=not allow_synthetic)

    @app.get("/api/v1/states/{uf}/{year}/rreo/{period}/history",response_model=StateHistoryResult)
    def history(request:Request,uf:Annotated[str,Path(pattern=r"^[A-Z]{2}$")],year:Year,period:Annotated[int,Path(ge=1,le=6)]):
        if uf not in STATES:raise HTTPException(422,"UF inválida")
        require_registry()
        data=comparisons.history(uf,year,period,allow_synthetic=allow_synthetic)
        return _render(request,StateHistoryResult,data,cacheable=not allow_synthetic)

    @app.get("/api/v1/states/{uf}/{year}/rreo/{period}/nature",response_model=StateNatureReport)
    def state_nature(request:Request,uf:Annotated[str,Path(pattern=r"^[A-Z]{2}$")],year:Year,
                     period:Annotated[int,Path(ge=1,le=6)],version:Version=None):
        if uf not in STATES:raise HTTPException(422,"UF inválida")
        info=require_registry().resolve(scope=scope_key("SICONFI",f"BR-{uf}",year,period,ANNEX),
                                        version=version,allow_synthetic=allow_synthetic)
        return _render(request,StateNatureReport,annotate(engine.state_nature(info["version"]),info),
                       cacheable=not info["synthetic"],explicit=version is not None)

    @app.get("/api/v1/states/{uf}/{year}/rreo/{period}/functions",response_model=StateFunctionReport)
    def state_functions(request:Request,uf:Annotated[str,Path(pattern=r"^[A-Z]{2}$")],year:Year,
                        period:Annotated[int,Path(ge=1,le=6)],version:Version=None):
        if uf not in STATES:raise HTTPException(422,"UF inválida")
        info=require_registry().resolve(scope=scope_key("SICONFI",f"BR-{uf}",year,period,"RREO-Anexo 02"),
                                        version=version,allow_synthetic=allow_synthetic)
        return _render(request,StateFunctionReport,annotate(engine.state_functions(info["version"]),info),
                       cacheable=not info["synthetic"],explicit=version is not None)

    @app.get("/api/v1/states/{uf}/{year}/rreo/{period}/cells",response_model=RreoCells)
    def state(request:Request,uf:Annotated[str,Path(pattern=r"^[A-Z]{2}$")],year:Year,
              period:Annotated[int,Path(ge=1,le=6)],version:Version=None,
              account:Annotated[str|None,Query(min_length=1,max_length=128)]=None,
              limit:Limit=50,offset:Offset=0):
        if uf not in STATES:
            raise HTTPException(422,"UF inválida")
        info=require_registry().resolve(scope=scope_key("SICONFI",f"BR-{uf}",year,period,ANNEX),
                                        version=version,allow_synthetic=allow_synthetic)
        result=engine.rreo(info["version"],account=account,limit=limit,offset=offset)
        return _render(request,RreoCells,annotate(result,info),cacheable=not info["synthetic"],explicit=version is not None)

    return app


app=create_app(catalog_root=os.environ.get("PLOA_CATALOG_DIR"),
               allow_synthetic=os.environ.get("PLOA_TEST_ALLOW_SYNTHETIC")=="1")
