"""Operador: revisão e ativação explícitas em lote, sem publicação automática.

Execute somente após revisar o relatório e as evidências que referencia.
"""
import argparse
import json
from pathlib import Path

from ploa.adapters.analytics.catalog import Catalog
from ploa.adapters.analytics.publications import PublicationRegistry, manifest_scope


def versions_from_report(catalog, report):
    if not isinstance(report,dict) or not isinstance(report.get("results"),list) or not report["results"]:
        raise ValueError("Relatório de candidatos inválido")
    versions=[];scopes=set()
    for entry in report["results"]:
        if entry.get("status")!="candidate":
            raise ValueError("Relatório incompleto: revise individualmente os recortes válidos")
        v=entry["version"]
        m=catalog.load(v,verify=True).manifest
        if (m.get("data_kind")!="source" or m["source"] not in ("SIOP","SICONFI") or
            any(m.get(key)!=entry.get(key) for key in ("publication","row_count","captures","annex"))):
            raise ValueError("Evidência não corresponde ao relatório de revisão")
        scope=manifest_scope(m)
        if scope in scopes:raise ValueError("Mais de um candidato para o mesmo recorte")
        scopes.add(scope);versions.append(v)
    return versions


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",type=Path,required=True)
    p.add_argument("--report",type=Path,required=True)
    actions=p.add_subparsers(dest="command",required=True)
    review=actions.add_parser("approve")
    review.add_argument("--confirm-reviewed",action="store_true",required=True)
    review.add_argument("--reviewer",required=True)
    review.add_argument("--public-review-reference",required=True)
    review.add_argument("--reason",required=True)
    activate=actions.add_parser("activate")
    activate.add_argument("--confirm-activation",action="store_true",required=True)
    args=p.parse_args()
    catalog=Catalog(args.root,create=False)
    registry=PublicationRegistry(catalog)
    versions=versions_from_report(catalog,json.loads(args.report.read_text(encoding="utf-8")))
    existing=registry._read()["reviews"]
    if args.command=="approve":
        # Preflight antes de qualquer registro: integridade e reconciliação dos anexos.
        from ploa.adapters.analytics.catalog import verify_indicator_projection,verify_state_function_report
        for v in versions:
            checked=catalog.load(v,verify=True)
            verify_indicator_projection(checked);verify_state_function_report(checked)
            if v in existing:
                registry._manifest(v,existing[v],verify=True)
        for v in versions:
            if v not in existing:
                registry.approve(v,reviewer=args.reviewer,review_reference=args.public_review_reference,reason=args.reason)
            print("Revisado:",v,flush=True)
    else:
        if any(v not in existing for v in versions):raise ValueError("Todos os candidatos precisam de aprovação prévia")
        for v in versions:
            registry._manifest(v,existing[v],verify=True)
        for v in versions:
            registry.activate(v)
            print("Ativado:",v,flush=True)
    print("Versões processadas:",len(versions))

if __name__=="__main__":main()
