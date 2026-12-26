"""Operação local/CI do catálogo analítico; não abre endpoint público."""
import argparse
import json
from pathlib import Path
import sys

from ploa.adapters.analytics.catalog import Catalog, CatalogError, stage_siop, stage_rreo, stage_state_legal, compare_state_legal
from ploa.adapters.analytics.engine import AnalyticsEngine
from ploa.adapters.analytics.result_cache import CacheBusy
from ploa.adapters.sources.common import SourceError


def main(argv=None):
    parser = argparse.ArgumentParser(description="Catálogo e consultas DuckDB de versões candidatas")
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--max-disk-mib", type=int, default=512)
    commands = parser.add_subparsers(dest="command", required=True)
    siop = commands.add_parser("stage-siop")
    siop.add_argument("--year", type=int, required=True)
    rreo = commands.add_parser("stage-rreo")
    rreo.add_argument("--year", type=int, required=True)
    rreo.add_argument("--uf", required=True)
    rreo.add_argument("--period", type=int, required=True)
    rreo.add_argument("--annex",choices=("01","02"),default="01")
    for name in ("query-siop", "query-rreo", "query-state-functions", "verify"):
        cmd = commands.add_parser(name)
        cmd.add_argument("--version", required=True)
        if name == "query-siop":
            cmd.add_argument("--function")
        if name == "query-rreo":
            cmd.add_argument("--account")
            cmd.add_argument("--limit", type=int, default=50)
            cmd.add_argument("--offset", type=int, default=0)
    legal=commands.add_parser("stage-state-legal",help="Piloto PR 2026, candidato não publicável")
    legal.add_argument("--stage",choices=("PLOA","LOA"),required=True)
    comparison=commands.add_parser("compare-state-legal")
    comparison.add_argument("--proposal",required=True)
    comparison.add_argument("--law",required=True)
    comparison.add_argument("--rreo",help="Versão do RREO para visão lado a lado, sem razão ou diferença")
    commands.add_parser("list")
    args = parser.parse_args(argv)
    try:
        catalog = Catalog(args.root, max_bytes=args.max_disk_mib * 1024 * 1024)
        if args.command == "stage-siop":
            version = stage_siop(catalog, args.year)
            result = catalog.load(version, verify=True).manifest
        elif args.command == "stage-rreo":
            version = stage_rreo(catalog, args.year, args.uf, args.period, annex="RREO-Anexo "+args.annex)
            result = catalog.load(version, verify=True).manifest
        elif args.command == "stage-state-legal":
            version=stage_state_legal(catalog,stage=args.stage)
            result=catalog.load(version,verify=True).manifest
        elif args.command == "compare-state-legal":
            result=compare_state_legal(catalog,args.proposal,args.law,rreo=args.rreo)
        elif args.command == "verify":
            result = catalog.load(args.version, verify=True).manifest
        elif args.command == "list":
            result = {"versions": catalog.versions(), "bytes": catalog.usage_bytes()}
        elif args.command == "query-siop":
            result = AnalyticsEngine(catalog).siop(args.version, function=args.function)
        elif args.command == "query-state-functions":
            result = AnalyticsEngine(catalog).state_functions(args.version)
        else:
            result = AnalyticsEngine(catalog).rreo(args.version, account=args.account, limit=args.limit, offset=args.offset)
    except (CatalogError, SourceError, CacheBusy, ValueError, OSError) as error:
        print(f"Operação não concluída: {error}", file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
