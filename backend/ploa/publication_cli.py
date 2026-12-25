"""Ferramenta de operador local para revisar e ativar; não substitui revisão humana."""
import argparse
import json
from pathlib import Path
import sys

from ploa.adapters.analytics.catalog import Catalog, CatalogError
from ploa.adapters.analytics.publications import PublicationNotFound, PublicationRegistry


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root",type=Path,required=True)
    commands=parser.add_subparsers(dest="command",required=True)
    review=commands.add_parser("approve",help="Registrar revisão externa concluída; não ativa")
    review.add_argument("--version",required=True)
    review.add_argument("--reviewer",required=True,help="Identificação interna de responsável")
    review.add_argument("--public-review-reference",required=True,help="Referência pública auditável; não incluir segredos")
    review.add_argument("--reason",required=True,help="Justificativa interna")
    activate=commands.add_parser("activate",help="Ativar versão revisada; preserva versões anteriores")
    activate.add_argument("--version",required=True)
    commands.add_parser("status")
    args=parser.parse_args(argv)
    try:
        registry=PublicationRegistry(Catalog(args.root,create=False))
        if args.command=="approve":
            record=registry.approve(args.version,reviewer=args.reviewer,review_reference=args.public_review_reference,reason=args.reason)
        elif args.command=="activate":
            record=registry.activate(args.version)
        else:
            record=registry.status()
        print(json.dumps(record,ensure_ascii=False,indent=2))
        return 0
    except (CatalogError,PublicationNotFound,ValueError,OSError) as error:
        print(f"Operação não concluída: {error}",file=sys.stderr)
        return 2


if __name__=="__main__":
    raise SystemExit(main())
