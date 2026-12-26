"""RREO, anexo 01 estadual: células de demonstrativo, sem somar linhas sobrepostas."""
from dataclasses import asdict
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import json
from time import sleep
from typing import Callable
from urllib.parse import urlencode

from ploa.adapters.sources.common import Fetch, SourceError, capture, get_bytes, validate_year
from ploa.domain.budget import Publication

RREO_ENDPOINT = "https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rreo"
STATES = dict(RO=11, AC=12, AM=13, RR=14, PA=15, AP=16, TO=17, MA=21, PI=22, CE=23,
              RN=24, PB=25, PE=26, AL=27, SE=28, BA=29, MG=31, ES=32, RJ=33, SP=35,
              PR=41, SC=42, RS=43, MS=50, MT=51, GO=52, DF=53)
ANNEX = "RREO-Anexo 01"
FIELDS = ("anexo", "rotulo", "coluna", "cod_conta", "conta")


class NoRreoCells(SourceError):
    """Consulta válida sem células; distinta de falha da fonte ou do contrato."""
    def __init__(self,captures):
        super().__init__("Nenhuma célula do RREO encontrada")
        self.captures=captures


def _reject_constant(value):
    raise SourceError("Constante JSON inválida")


def _integer(value) -> int:
    if type(value) is int:
        return value
    if isinstance(value, str) and value.isascii() and value.isdigit():
        return int(value)
    raise SourceError("Campo inteiro do RREO inválido")


def _value(value) -> str | None:
    if value is None:
        return None
    if type(value) not in (int, Decimal, str):
        raise SourceError("Valor de célula inválido")
    try:
        number = Decimal(value)
    except InvalidOperation as error:
        raise SourceError("Valor de célula inválido") from error
    if not number.is_finite() or abs(number.adjusted()) > 100:
        raise SourceError("Valor de célula não finito ou fora do limite")
    return format(number, "f")


def read_rreo(year: int, state: str, period: int, *, fetch: Fetch = get_bytes,
              pause: Callable[[float], None] = sleep, max_pages: int = 10, annex: str = ANNEX) -> dict:
    validate_year(year)
    if state not in STATES or type(period) is not int or not 1 <= period <= 6:
        raise SourceError("UF ou bimestre inválido")
    if type(max_pages) is not int or not 1 <= max_pages <= 20:
        raise SourceError("Limite de páginas inválido")
    if annex not in (ANNEX, "RREO-Anexo 02"):
        raise SourceError("Anexo não suportado")
    filters = dict(an_exercicio=year, nr_periodo=period, co_tipo_demonstrativo="RREO",
                   co_esfera="E", id_ente=STATES[state], no_anexo=annex)
    base_url = RREO_ENDPOINT + "?" + urlencode(filters)
    captures, cells, seen = [], [], set()
    offset = 0
    for index in range(max_pages):
        if index:
            pause(1.1)  # uma requisição por segundo, com folga; execução serial
        url = base_url + "&" + urlencode({"offset": offset, "limit": 5000})
        raw, receipt = capture(url, 8 * 1024 * 1024, fetch)
        captures.append(receipt)
        try:
            page = json.loads(raw, parse_float=Decimal, parse_constant=_reject_constant)
        except (ValueError, UnicodeError) as error:
            raise SourceError("JSON RREO inválido") from error
        if not isinstance(page, dict) or type(page.get("hasMore")) is not bool or not isinstance(page.get("items"), list):
            raise SourceError("Envelope RREO divergente")
        items = page["items"]
        if len(items) > 5000 or ("offset" in page and _integer(page["offset"]) != offset) or (
            "count" in page and _integer(page["count"]) != len(items)
        ):
            raise SourceError("Metadados de paginação inconsistentes")
        if page["hasMore"] and not items:
            raise SourceError("Página vazia não pode indicar continuação")
        for item in items:
            if not isinstance(item, dict) or not set((*FIELDS, "valor", "exercicio", "periodo", "cod_ibge", "uf", "demonstrativo")) <= set(item):
                raise SourceError("Campo obrigatório do RREO ausente")
            if (_integer(item["exercicio"]) != year or _integer(item["periodo"]) != period
                    or _integer(item["cod_ibge"]) != STATES[state] or item["uf"] != state
                    or item["demonstrativo"] != "RREO" or item["anexo"] != annex):
                raise SourceError("Célula fora do ente, exercício, período ou anexo solicitado")
            key = tuple(item[field] for field in FIELDS)
            if any(value is not None and not isinstance(value, str) for value in key):
                raise SourceError("Identidade de célula inválida")
            if not item["coluna"] or not item["conta"] or key in seen:
                raise SourceError("Célula sem rótulo essencial ou duplicada")
            seen.add(key)
            cells.append({**dict(zip(FIELDS, key)), "value": _value(item["valor"])})
        if not page["hasMore"]:
            break
        offset += len(items)
    else:
        raise SourceError("Limite de páginas atingido: captura incompleta")
    if not cells:
        raise NoRreoCells(captures)
    digest = sha256(json.dumps([receipt["sha256"] for receipt in captures], separators=(",", ":")).encode()).hexdigest()
    publication = Publication(f"siconfi-rreo-{state}-{year}-{period}-{digest}", f"BR-{state}", year, base_url)
    return {"status": "candidate", "source": "SICONFI", "publication": asdict(publication),
            "period": period, "annex": annex, "row_count": len(cells), "captures": captures,
            "scope": "report_cells_not_additive", "cells": cells}
