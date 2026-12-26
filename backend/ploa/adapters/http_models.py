"""Contratos de saída HTTP; valores monetários são strings decimais ou nulos."""
from typing import Literal
from pydantic import BaseModel, ConfigDict


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Identity(Contract):
    id: str
    jurisdiction: str
    fiscal_year: int
    source_uri: str


class Receipt(Contract):
    url: str
    sha256: str
    bytes: int
    captured_at: str


class PublicPublication(Contract):
    source: Literal["SIOP","SICONFI"]
    scope: str
    publication: Identity
    row_count: int
    period: int | None=None
    annex: str | None=None
    checksum_verified: bool | None=None
    version: str
    status: Literal["published"]
    synthetic: bool
    reviewed_at: str
    published_at: str
    manifest_sha256: str
    review_reference: str
    active: bool
    last_activated_at: str | None=None
    captures: list[Receipt]


class PublicationList(Contract):
    total: int
    limit: int
    offset: int
    items: list[PublicPublication]


class Status(Contract):
    status: Literal["ready","awaiting_publication","not_configured"]
    active_publications: int
    last_publication_at: str | None=None
    last_activation_at: str | None=None


class Amounts(Contract):
    proposed: str | None
    congress_approved: str | None
    approved: str | None
    authorized: str | None
    committed: str | None
    liquidated: str | None
    paid: str | None


class BudgetFunction(Contract):
    code: str
    label: str
    row_count: int
    amounts_brl: Amounts


class ReadResult(Contract):
    status: Literal["published"]
    version: str
    publication: Identity
    scope: str
    synthetic: bool
    published_at: str
    provenance: str
    row_count: int


class FederalOverview(ReadResult):
    amounts_brl: Amounts
    functions: list[BudgetFunction]


class Cell(Contract):
    anexo: str | None
    rotulo: str | None
    coluna: str | None
    cod_conta: str | None
    conta: str | None
    value: str | None


class RreoCells(ReadResult):
    limit: int
    offset: int
    cells: list[Cell]


class StateAvailability(Contract):
    uf: str
    status: Literal["available","unavailable"]
    version: str | None
    row_count: int | None
    published_at: str | None
    synthetic: bool | None


class StateCoverage(Contract):
    year: int
    period: int
    annex: Literal["RREO-Anexo 01"]
    available_count: int
    states: list[StateAvailability]
