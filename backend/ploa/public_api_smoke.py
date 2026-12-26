"""Homologação sintética de HTTP real. Nunca promove capturas de fonte."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import json
from pathlib import Path
from statistics import median
from time import perf_counter

import httpx

from ploa.adapters.analytics.catalog import Catalog, stage_siop, stage_rreo
from ploa.adapters.analytics.publications import PublicationRegistry
from ploa.analytics_benchmark import synthetic_fetch
from ploa.domain.state_indicators import METRICS, REVENUE_CODE, REVENUE_ACCOUNT
from ploa.adapters.sources.siconfi import STATES


def prepare(root):
    catalog=Catalog(root)
    registry=PublicationRegistry(catalog)
    old=stage_siop(catalog,2025,fetch=synthetic_fetch(40000))
    active=stage_siop(catalog,2025,fetch=synthetic_fetch(80000))
    candidate=stage_siop(catalog,2025,fetch=synthetic_fetch(80001))
    def state(uf,year,period,paid):
        item={"exercicio":year,"periodo":period,"demonstrativo":"RREO","cod_ibge":STATES[uf],"uf":uf,
              "anexo":"RREO-Anexo 01","rotulo":"TESTE","coluna":"PREVISÃO INICIAL","cod_conta":"TEST01","conta":"Conta de teste","valor":"0.10"}
        amounts=("90.00","100.00","110.10","80.00","100.00","90.00","75.00",paid)
        metrics=[{**item,"rotulo":"Padrão","coluna":m.column,"cod_conta":m.code,"conta":m.account,"valor":v}
                 for m,v in zip(METRICS.values(),amounts)]
        rate={**item,"rotulo":"Padrão","coluna":"% (c/a)","cod_conta":REVENUE_CODE,"conta":REVENUE_ACCOUNT,"valor":"110.10"}
        return stage_rreo(catalog,year,uf,period,fetch=lambda *_:json.dumps({"items":[item,*metrics,rate],"hasMore":False}).encode())
    rreo=state("PR",2025,6,"60.05")
    pr5=state("PR",2025,5,"50.00")
    sp5=state("SP",2025,5,"0.00")
    pr26=state("PR",2026,5,"72.00")
    for version in (old,active,rreo,pr5,sp5,pr26):
        assert catalog.load(version).manifest["data_kind"]=="synthetic"
        registry.approve(version,reviewer="CI TEST",review_reference="fixture:synthetic",reason="Contrato HTTP sintético",allow_synthetic=True)
        registry.activate(version,allow_synthetic=True)
    return {"active":active,"old":old,"candidate":candidate,"rreo":rreo,"pr5":pr5,"sp5":sp5,"pr26":pr26}


def check(base,versions):
    with httpx.Client(base_url=base,timeout=20,trust_env=False) as client:
        assert client.get("/healthz").json()=={"status":"ok"}
        status=client.get("/api/v1/status").json()
        assert status["active_publications"]==5
        listing=client.get("/api/v1/publications").json()
        assert listing["total"]==6
        assert client.get(f'/api/v1/publications/{versions["candidate"]}').status_code==404
        old=client.get("/api/v1/federal/2025/overview",params={"version":versions["old"]}).json()
        assert old["row_count"]==40000 and old["synthetic"] is True
        rreo=client.get("/api/v1/states/PR/2025/rreo/6/cells").json()
        assert rreo["row_count"]==10 and rreo["cells"][0]["value"]=="0.10"
        assert rreo["indicators"]["metrics"]["expense_paid"]["value"]=="60.05"
        assert rreo["indicators"]["percentages"]["expense_paid"]=="60.1"
        filtered=client.get("/api/v1/states/PR/2025/rreo/6/cells",params={"account":"missing"}).json()
        assert filtered["row_count"]==0 and filtered["indicators"]==rreo["indicators"]
        coverage=client.get("/api/v1/states/2025/rreo/6/coverage")
        assert coverage.status_code==200 and coverage.headers["cache-control"]=="no-store"
        payload=coverage.json()
        assert payload["available_count"]==1 and len(payload["states"])==27
        assert next(item for item in payload["states"] if item["uf"]=="PR")["version"]==versions["rreo"]
        assert all(item["version"] is None for item in payload["states"] if item["uf"]!="PR")
        compare=client.get("/api/v1/states/2025/rreo/5/comparison")
        assert compare.status_code==200 and compare.headers["cache-control"]=="no-store"
        comp=compare.json()
        assert comp["available_count"]==2 and len(comp["states"])==27
        assert next(x for x in comp["states"] if x["uf"]=="SP")["indicators"]["metrics"]["expense_paid"]["value"]=="0.00"
        history=client.get("/api/v1/states/PR/2025/rreo/5/history").json()
        assert len(history["bimesters"])==6 and len(history["years"])==2
        assert history["bimesters"][4]["version"]==versions["pr5"]
        assert history["years"][1]["indicators"]["metrics"]["expense_paid"]["value"]=="72.00"
        # 24 requisições concorrentes, sem conexão a nenhuma fonte oficial.
        def get(_):
            start=perf_counter()
            response=client.get("/api/v1/federal/2025/overview")
            elapsed=(perf_counter()-start)*1000
            assert response.status_code==200,(response.status_code,response.text)
            body=response.json()
            assert body["version"]==versions["active"] and body["synthetic"] is True and body["row_count"]==80000
            assert Decimal(body["amounts_brl"]["paid"])==Decimal("8008000.00")
            assert response.headers["cache-control"]=="no-store"
            return elapsed
        with ThreadPoolExecutor(max_workers=8) as workers:
            delays=list(workers.map(get,range(24)))
        sorted_delays=sorted(delays)
        assert client.post("/api/v1/publications",json={}).status_code==405
    print(json.dumps({"synthetic":True,"requests":len(delays),"concurrency":8,
                      "p50_ms":round(median(delays),3),"p95_ms":round(sorted_delays[22],3),
                      "active_publications":status["active_publications"],"historical_version_checked":True,
                      "unapproved_candidate_hidden":True,"catalog_mount":"read-only in CI"},indent=2))


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("action",choices=("prepare","check"))
    parser.add_argument("--root",type=Path)
    parser.add_argument("--versions",type=Path,required=True)
    parser.add_argument("--base",default="http://127.0.0.1:18081")
    args=parser.parse_args()
    if args.action=="prepare":
        if args.root is None: parser.error("--root required")
        args.versions.write_text(json.dumps(prepare(args.root)))
    else:
        check(args.base,json.loads(args.versions.read_text()))
