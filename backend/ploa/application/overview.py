"""Caso de uso e porta de leitura de dados."""
from dataclasses import dataclass
from decimal import Decimal
from typing import Iterable, Protocol

from ploa.domain.budget import BudgetLine, Publication, summarize


class BudgetReader(Protocol):
    def read(self, publication: Publication) -> Iterable[BudgetLine]: ...


@dataclass(frozen=True, slots=True)
class Overview:
    publication: Publication
    amounts: tuple[tuple[str, Decimal | None], ...]


def budget_overview(reader: BudgetReader, publication: Publication) -> Overview:
    return Overview(publication, tuple(summarize(publication, reader.read(publication)).items()))
