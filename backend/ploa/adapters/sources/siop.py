"""SIOP OFSS: contrato anual Parquet + checksum oficial; candidatos agregados por função."""
from dataclasses import asdict
from decimal import Decimal
from io import BytesIO
import re

import pyarrow as pa
import pyarrow.parquet as pq

from ploa.adapters.sources.common import Fetch, SourceError, capture, get_bytes, validate_year
from ploa.domain.budget import BudgetLine, Publication, from_minor_units, summarize, to_minor_units

BASE_URL = "https://www1.siop.planejamento.gov.br/downloads/rdf"
CODES = (
    "esfera_codigo", "unidade_orcamentaria_codigo", "funcao_codigo", "subfuncao_codigo",
    "programa_codigo", "acao_codigo", "subtitulo_codigo", "plano_orcamentario_codigo",
    "categoria_economica_codigo", "grupo_natureza_despesa_codigo", "modalidade_aplicacao_codigo",
    "elemento_despesa_codigo", "fonte_recursos_codigo", "identificador_uso_codigo",
    "resultado_primario_codigo",
)
STAGE_COLUMNS = {
    "proposed": "valor_projeto_lei", "congress_approved": "valor_autografo",
    "approved": "valor_dotacao_inicial", "authorized": "valor_lei_mais_creditos",
    "committed": "valor_empenhado", "liquidated": "valor_liquidado", "paid": "valor_pago",
}
COLUMNS = ("exercicio", "funcao_descricao", *CODES, *STAGE_COLUMNS.values())


def _expected_checksum(data: bytes, name: str) -> str:
    try:
        matches = [
            m.group(1).lower()
            for line in data.decode("ascii").splitlines()
            if (m := re.fullmatch(r"([a-fA-F0-9]{64})[ \t]+\*?" + re.escape(name), line.strip()))
        ]
    except UnicodeDecodeError as error:
        raise SourceError("Manifesto de hash inválido") from error
    if len(matches) != 1:
        raise SourceError("Hash oficial não identificado de forma única")
    return matches[0]


def _format_amounts(amounts: dict) -> dict:
    return {key: format(value, "f") if value is not None else None for key, value in amounts.items()}


def read_siop(year: int, *, fetch: Fetch = get_bytes) -> dict:
    validate_year(year)
    name = f"loa{year}.parquet"
    url = f"{BASE_URL}/{name}"
    checksum, hash_receipt = capture(f"{BASE_URL}/loa{year}.sha256", 64 * 1024, fetch)
    expected = _expected_checksum(checksum, name)
    data, file_receipt = capture(url, 16 * 1024 * 1024, fetch)
    if file_receipt["sha256"] != expected:
        raise SourceError("SHA-256 não confere com o manifesto oficial")
    publication = Publication(f"siop-{year}-{expected}", "BR", year, url)
    groups: dict[str, dict] = {}
    seen = set()
    raw_totals = dict.fromkeys(STAGE_COLUMNS, 0)
    row_count = 0
    try:
        parquet = pq.ParquetFile(BytesIO(data))
        schema = parquet.schema_arrow
        if not set(COLUMNS) <= set(schema.names) or parquet.metadata.num_rows > 1_000_000:
            raise SourceError("Colunas faltantes ou limite de linhas excedido")
        if not pa.types.is_integer(schema.field("exercicio").type):
            raise SourceError("Tipo de exercício inválido")
        if any(not (pa.types.is_string(schema.field(name).type) or pa.types.is_large_string(schema.field(name).type))
               for name in (*CODES, "funcao_descricao")):
            raise SourceError("Classificações devem ser strings")
        if any(schema.field(name).type != pa.decimal128(18, 2) for name in STAGE_COLUMNS.values()):
            raise SourceError("Tipo monetário divergente do contrato SIOP")
        for batch in parquet.iter_batches(batch_size=4096, columns=list(COLUMNS), use_threads=False):
            for row in batch.to_pylist():
                if row["exercicio"] != year:
                    raise SourceError("Exercício da linha difere da partição")
                key = tuple(row[name] for name in CODES)
                if any(not isinstance(code, str) or not code for code in key) or key in seen:
                    raise SourceError("Grão inválido ou classificação duplicada")
                seen.add(key)
                row_count += 1
                function = row["funcao_codigo"]
                group = groups.setdefault(function, {"label": "", "rows": 0, "sums": dict.fromkeys(STAGE_COLUMNS, 0)})
                label = row["funcao_descricao"] or ""
                if group["label"] and label and group["label"] != label:
                    raise SourceError("Descrições conflitantes na mesma função")
                group["label"] = group["label"] or label
                group["rows"] += 1
                for stage, column in STAGE_COLUMNS.items():
                    value = row[column]
                    if stage == "congress_approved" and year < 2010:
                        if value is not None:
                            raise SourceError("Autógrafo histórico divergente da documentação")
                        continue
                    if not isinstance(value, Decimal):
                        raise SourceError("Valor monetário obrigatório ausente")
                    amount = to_minor_units(value)
                    group["sums"][stage] += amount
                    raw_totals[stage] += amount
    except (pa.ArrowException, OSError) as error:
        raise SourceError("Parquet SIOP inválido") from error
    if not row_count:
        raise SourceError("Partição SIOP vazia")
    function_rows, budget_lines = [], []
    for code, group in sorted(groups.items()):
        amounts = {stage: None if stage == "congress_approved" and year < 2010 else from_minor_units(amount)
                   for stage, amount in group["sums"].items()}
        budget_lines.append(BudgetLine(publication, code, **amounts))
        function_rows.append({"code": code, "label": group["label"], "row_count": group["rows"],
                              "amounts_brl": _format_amounts(amounts)})
    totals = summarize(publication, budget_lines)
    independently_summed = {stage: None if stage == "congress_approved" and year < 2010 else from_minor_units(amount)
                            for stage, amount in raw_totals.items()}
    if totals != independently_summed:
        raise SourceError("Totais por função não conciliam com as linhas da partição")
    return {
        "status": "candidate", "source": "SIOP", "scope": "OFSS", "publication": asdict(publication),
        "row_count": row_count, "checksum_verified": True, "captures": [hash_receipt, file_receipt],
        "amounts_brl": _format_amounts(totals), "functions": function_rows,
    }
