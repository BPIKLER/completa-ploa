"""Catálogo exclusivamente sintético, descartável, sem acesso às fontes."""
import argparse
import json
from pathlib import Path

from ploa.adapters.analytics.catalog import Catalog
from ploa.adapters.analytics.publications import PublicationRegistry
from ploa.adapters.sources.siconfi import STATES, ANNEX
from ploa.domain.state_indicators import METRICS

MARKER_NAME=".ploa-loadtest-synthetic"
MARKER="ploa-loadtest-v1\n"
YEARS=(2022,2023,2024,2025)
STATE_PERIODS=(5,6)
FEDERAL_ROWS=80_000
HISTORICAL_ROWS=40_000
BASE_RREO_ROWS=690
RREO_ROWS=BASE_RREO_ROWS+len(METRICS)


def synthetic_rreo(uf,year,period):
    items=[]
    for ordinal in range(BASE_RREO_ROWS):
        account, column=divmod(ordinal,6)
        items.append({"exercicio":year,"periodo":period,"demonstrativo":"RREO","cod_ibge":STATES[uf],"uf":uf,
                      "anexo":ANNEX,"rotulo":f"Rótulo TESTE {account:03}","coluna":f"Coluna TESTE {column+1}",
                      "cod_conta":f"T{account:03}","conta":f"Conta TESTE {account:03}","valor":"0.10"})
    for m in METRICS.values():
        items.append({**items[0],"rotulo":"Padrão","coluna":m.column,"cod_conta":m.code,"conta":m.account})
    return json.dumps({"items":items,"hasMore":False},ensure_ascii=False,separators=(",",":")).encode()


def prepare(root, *, federal_rows=FEDERAL_ROWS, historical_rows=HISTORICAL_ROWS,
            years=YEARS, states=tuple(STATES), periods=STATE_PERIODS):
    from ploa.adapters.analytics.catalog import stage_siop, stage_rreo
    from ploa.analytics_benchmark import synthetic_fetch
    root=Path(root)
    if root.is_symlink() or (root.exists() and (not root.is_dir() or any(root.iterdir()))):
        raise ValueError("A homologação exige diretório novo ou vazio, não use catálogo existente")
    if not years or 2025 not in years or not states or not periods or not 0<historical_rows<federal_rows:
        raise ValueError("Escopo de fixture inválido")
    catalog=Catalog(root)
    registry=PublicationRegistry(catalog)
    def publish(version):
        if catalog.load(version).manifest["data_kind"]!="synthetic":
            raise ValueError("Homologação só aceita capturas sintéticas")
        registry.approve(version,reviewer="CI LOAD TEST",review_reference="fixture:loadtest",
                         reason="Homologação sintética descartável",allow_synthetic=True)
        registry.activate(version,allow_synthetic=True)
    old=stage_siop(catalog,2025,fetch=synthetic_fetch(historical_rows,2025));publish(old)
    federal={}
    for year in years:
        version=stage_siop(catalog,year,fetch=synthetic_fetch(federal_rows,year));publish(version)
        federal[str(year)]={"version":version,"rows":federal_rows}
    state_index=[]
    for uf in states:
        for period in periods:
            raw=synthetic_rreo(uf,2025,period)
            version=stage_rreo(catalog,2025,uf,period,fetch=lambda *_:raw);publish(version)
            state_index.append({"uf":uf,"year":2025,"period":period,"version":version,"rows":RREO_ROWS})
    (root/MARKER_NAME).write_text(MARKER,encoding="ascii")
    return {"synthetic":True,"federal":federal,"historical":{"year":2025,"version":old,"rows":historical_rows},
            "states":state_index,"publications":len(federal)+len(state_index)+1,
            "active_publications":len(federal)+len(state_index),
            "federal_rows":len(years)*federal_rows+historical_rows,"state_cells":len(state_index)*RREO_ROWS,
            "catalog_bytes":catalog.usage_bytes()}


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root",type=Path,required=True)
    parser.add_argument("--index",type=Path,required=True)
    args=parser.parse_args()
    if args.index.exists():
        parser.error("Índice de teste já existe")
    result=prepare(args.root)
    args.index.write_text(json.dumps(result),encoding="utf-8")
    print(json.dumps({k:v for k,v in result.items() if k not in ("federal","historical","states")},indent=2))
