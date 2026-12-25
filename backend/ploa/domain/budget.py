"""Regras do domínio. Independentes de HTTP, armazenamento e fontes externas."""
from dataclasses import dataclass
from decimal import Decimal
from typing import Iterable

STAGES = ("proposed", "congress_approved", "approved", "authorized", "committed", "liquidated", "paid")


def to_minor_units(amount: Decimal) -> int:
    if not isinstance(amount, Decimal) or not amount.is_finite():
        raise ValueError("Valores monetários devem ser Decimal finito")
    numerator, denominator = amount.as_integer_ratio()
    numerator *= 100
    if numerator % denominator:
        raise ValueError("Valores em BRL devem ser normalizados para centavos")
    return numerator // denominator


def from_minor_units(amount: int) -> Decimal:
    sign = "-" if amount < 0 else ""
    amount = abs(amount)
    return Decimal(f"{sign}{amount // 100}.{amount % 100:02d}")


@dataclass(frozen=True, slots=True)
class Publication:
    id: str
    jurisdiction: str
    fiscal_year: int
    source_uri: str

    def __post_init__(self) -> None:
        if not self.id or not self.jurisdiction or not self.source_uri:
            raise ValueError("Publicação exige identidade, ente e origem")
        if not 1900 <= self.fiscal_year <= 2200:
            raise ValueError("Exercício inválido")


@dataclass(frozen=True, slots=True)
class BudgetLine:
    publication: Publication
    key: str
    proposed: Decimal | None = None
    approved: Decimal | None = None
    authorized: Decimal | None = None
    committed: Decimal | None = None
    liquidated: Decimal | None = None
    paid: Decimal | None = None
    congress_approved: Decimal | None = None

    def __post_init__(self) -> None:
        if not self.key:
            raise ValueError("Linha exige chave de granularidade")
        for stage in STAGES:
            amount = getattr(self, stage)
            if amount is not None:
                to_minor_units(amount)


def summarize(publication: Publication, rows: Iterable[BudgetLine]) -> dict[str, Decimal | None]:
    """Agrega somente linhas disjuntas da MESMA publicação.

    Ausência em qualquer linha invalida aquele total, evitando divulgar somas
    parciais como completas. A normalização das chaves compete ao adaptador.
    Não consolida entes ou transferências intergovernamentais.
    """
    seen: set[str] = set()
    sums = dict.fromkeys(STAGES, 0)
    missing: set[str] = set()
    for row in rows:
        if row.publication != publication:
            raise ValueError("Não misturar versões, entes ou exercícios")
        if row.key in seen:
            raise ValueError("Chave de granularidade duplicada")
        seen.add(row.key)
        for stage in STAGES:
            amount = getattr(row, stage)
            if amount is None:
                missing.add(stage)
            else:
                sums[stage] += to_minor_units(amount)
    return {
        stage: from_minor_units(sums[stage]) if seen and stage not in missing else None
        for stage in STAGES
    }
