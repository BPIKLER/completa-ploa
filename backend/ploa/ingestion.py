"""Validação de fontes fora da API pública. Nenhum candidato é ativado aqui."""
import argparse
import json
from pathlib import Path
import sys

from ploa.adapters.sources.common import SourceError
from ploa.adapters.sources.siop import read_siop
from ploa.adapters.sources.siconfi import STATES, read_rreo


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Capturar e validar uma partição candidata")
    parser.add_argument("source", choices=["siop", "rreo"])
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--uf", choices=sorted(STATES), default="PR")
    parser.add_argument("--period", type=int, choices=range(1, 7), default=6)
    parser.add_argument("--output", type=Path, help="JSON candidato; não é publicação aprovada")
    args = parser.parse_args(argv)
    try:
        candidate = (read_siop(args.year) if args.source == "siop"
                     else read_rreo(args.year, args.uf, args.period))
        if args.output:
            args.output.write_text(json.dumps(candidate, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except (SourceError, OSError) as exc:
        print(f"Captura não aprovada: {exc}", file=sys.stderr)
        return 2
    # Log de CI: identidade, cobertura e evidências, sem escrever um espelho do acervo.
    fields = ("status", "source", "publication", "scope", "row_count", "checksum_verified", "captures", "period", "annex")
    summary = {key: candidate[key] for key in fields if key in candidate}
    if args.source == "siop":
        summary["function_count"] = len(candidate["functions"])
        summary["amounts_brl"] = candidate["amounts_brl"]
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
