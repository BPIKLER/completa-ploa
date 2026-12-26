"""Operador: captura serial e revisão analítica para o produto individual.

Não ativa, não publica, não inicia requisições em função do visitante.
"""
import argparse
import json
from pathlib import Path
from time import sleep
from ploa.adapters.analytics.catalog import Catalog, stage_rreo, stage_siop, CatalogError
from ploa.adapters.analytics.engine import AnalyticsEngine
from ploa.adapters.analytics.classifications import explore
from ploa.adapters.sources.siconfi import STATES, NoRreoCells
from ploa.adapters.sources.common import SourceError

def collect(root,year,period,ufs,*,federal=True):
    catalog=Catalog(root)
    engine=AnalyticsEngine(catalog)
    results=[]
    def entry(version,extra):
        m=catalog.load(version,verify=True).manifest
        return {"version":version,"publication":m["publication"],"row_count":m["row_count"],
                "captures":m["captures"],"annex":m.get("annex"),**extra}
    if federal:
        try:
            v=stage_siop(catalog,year)
            r=explore(engine,v)
            results.append(entry(v,{"status":"candidate","dimensions":list(r["facets"]),
                                   "amounts_brl":r["amounts_brl"]}))
        except (SourceError,CatalogError,ValueError,OSError) as error:
            results.append({"source":"SIOP","status":"failed","reason":str(error)})
        print(json.dumps(results[-1],ensure_ascii=False),flush=True)
    for uf in ufs:
        for annex in ("RREO-Anexo 01","RREO-Anexo 02"):
            sleep(1.1)
            try:
                version=stage_rreo(catalog,year,uf,period,annex=annex)
                if annex.endswith("02"):
                    report=engine.state_functions(version)
                    extra={"status":"candidate","function_count":len(report["functions"]),
                           "totals_brl":report["totals_brl"],
                           "reconciled_subfunctions":{key:sum(f["subfunctions_reconciled"][key] for f in report["functions"]) for key in report["totals_brl"]}}
                else:
                    report=engine.state_nature(version)
                    extra={"status":"candidate","available_gnd_values":sum(v is not None for g in report["groups"] for v in g["amounts_brl"].values())}
                results.append(entry(version,{"uf":uf,**extra}))
            except NoRreoCells as error:
                results.append({"uf":uf,"annex":annex,"status":"missing","captures":error.captures})
            except (SourceError,CatalogError,ValueError,OSError) as error:
                results.append({"uf":uf,"annex":annex,"status":"failed","reason":str(error)})
            print(json.dumps(results[-1],ensure_ascii=False),flush=True)
    return {"year":year,"period":period,"catalog_bytes":catalog.usage_bytes(),"results":results}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",type=Path,required=True)
    p.add_argument("--year",type=int,required=True)
    p.add_argument("--period",type=int,choices=range(1,7),required=True)
    p.add_argument("--uf",choices=sorted(STATES),action="append")
    p.add_argument("--skip-federal",action="store_true")
    p.add_argument("--report",type=Path,required=True)
    args=p.parse_args()
    result=collect(args.root,args.year,args.period,args.uf or sorted(STATES),federal=not args.skip_federal)
    args.report.write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print("Candidatos:",sum(x["status"]=="candidate" for x in result["results"]),"de",len(result["results"]), "bytes:",result["catalog_bytes"])
if __name__=="__main__":main()
