"""Inventário serial de candidatos RREO, sem ativação ou agregação de células."""
import argparse
from decimal import Decimal
import json
from pathlib import Path
import tempfile
from time import perf_counter, sleep

from ploa.adapters.analytics.catalog import Catalog, CatalogError, stage_rreo
from ploa.adapters.analytics.engine import AnalyticsEngine
from ploa.adapters.sources.common import SourceError, get_bytes, validate_year
from ploa.adapters.sources.siconfi import ANNEX, FIELDS, NoRreoCells, STATES
from ploa.domain.state_indicators import indicators


def verify_cells(catalog, version):
    """Confere identidade e valor de cada célula do DuckDB com o JSON retido."""
    loaded=catalog.load(version,verify=True)
    m=loaded.manifest
    expected=[]
    for receipt in m["captures"]:
        raw=(loaded.path.parent/receipt["filename"]).read_bytes()
        for item in json.loads(raw,parse_float=Decimal)["items"]:
            value=item["valor"]
            expected.append({**{k:item[k] for k in FIELDS},
                             "value":None if value is None else format(Decimal(value),"f")})
    if len(expected)!=m["row_count"]:
        raise CatalogError("Contagem original não concilia")
    engine=AnalyticsEngine(catalog)
    expected_indicators=indicators(m["publication"]["fiscal_year"],expected)
    for offset in range(0,len(expected),200):
        result=engine.rreo(version,limit=200,offset=offset)
        if (result["row_count"]!=len(expected) or result["cells"]!=expected[offset:offset+200]
                or result["indicators"]!=expected_indicators):
            raise CatalogError("Células DuckDB não conciliam com JSON retido")
    return len(expected), {k:v["status"] for k,v in expected_indicators["metrics"].items()}


def inventory(catalog, year, period, *, fetch=get_bytes, pause=sleep, emit=print):
    validate_year(year)
    if type(period) is not int or period not in range(1,7):
        raise SourceError("Bimestre inválido")
    if catalog.versions():
        raise CatalogError("Inventário exige catálogo novo e isolado")
    results=[]
    for index,uf in enumerate(sorted(STATES)):
        if index:
            pause(1.1)
        started=perf_counter()
        try:
            version=stage_rreo(catalog,year,uf,period,fetch=fetch)
            m=catalog.load(version,verify=True).manifest
            cells,metric_status=verify_cells(catalog,version)
            item={"uf":uf,"status":"candidate","version":version,"data_kind":m["data_kind"],
                  "verified_cells":cells,"indicator_status":metric_status,"catalog_bytes":sum(f["bytes"] for f in m["files"])+(catalog.root/version/"manifest.json").stat().st_size,
                  "captures":[{key:c[key] for key in ("url","bytes","sha256","captured_at")} for c in m["captures"]]}
        except NoRreoCells as exc:
            item={"uf":uf,"status":"no_cells","captures":exc.captures}
        except (SourceError, CatalogError) as exc:
            item={"uf":uf,"status":"failed","reason":str(exc)}
        item["elapsed_ms"]=round(1000*(perf_counter()-started),3)
        results.append(item)
        emit("RREO_STATE "+json.dumps(item,ensure_ascii=False))
    summary={"year":year,"period":period,"annex":ANNEX,"attempted":len(results),
             **{status:sum(r["status"]==status for r in results) for status in ("candidate","no_cells","failed")},
             "total_cells":sum(r.get("verified_cells",0) for r in results),
             "available_indicators":sum(sum(status=="available" for status in r.get("indicator_status",{}).values()) for r in results),
             "catalog_bytes":catalog.usage_bytes(),"published":0,"synthetic":fetch is not get_bytes}
    emit("RREO_INVENTORY "+json.dumps(summary,ensure_ascii=False))
    return {"summary":summary,"states":results}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--year",type=int,required=True)
    parser.add_argument("--period",type=int,choices=range(1,7),required=True)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="ploa-state-inventory-") as root:
        result=inventory(Catalog(Path(root)),args.year,args.period)
    return 2 if result["summary"]["failed"] else 0


if __name__=="__main__":
    raise SystemExit(main())
