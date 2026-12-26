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


class IndicatorMetric(Contract):
    status: Literal["available","missing","null_value","ambiguous","unexpected_identity","invalid_amount","unsupported_year"]
    value: str | None
    code: str
    account: str
    column: str


class IndicatorMetrics(Contract):
    revenue_initial: IndicatorMetric
    revenue_updated: IndicatorMetric
    revenue_realized: IndicatorMetric
    expense_initial: IndicatorMetric
    expense_updated: IndicatorMetric
    expense_committed: IndicatorMetric
    expense_liquidated: IndicatorMetric
    expense_paid: IndicatorMetric


class IndicatorPercentages(Contract):
    revenue_realized: str | None
    expense_committed: str | None
    expense_liquidated: str | None
    expense_paid: str | None


class StateIndicators(Contract):
    methodology: Literal["rreo-anexo01-excluding-intra-v1"]
    mapping_year: int | None
    metrics: IndicatorMetrics
    percentages: IndicatorPercentages


class RreoCells(ReadResult):
    indicators: StateIndicators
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


class ComparisonMetric(Contract):
    status: Literal["available","missing","null_value","ambiguous","unexpected_identity","invalid_amount","unsupported_year"]
    value: str | None


class ComparisonMetrics(Contract):
    revenue_initial: ComparisonMetric
    revenue_updated: ComparisonMetric
    revenue_realized: ComparisonMetric
    expense_initial: ComparisonMetric
    expense_updated: ComparisonMetric
    expense_committed: ComparisonMetric
    expense_liquidated: ComparisonMetric
    expense_paid: ComparisonMetric


class CompactIndicators(Contract):
    mapping_year: int | None
    metrics: ComparisonMetrics
    percentages: IndicatorPercentages


class ComparisonEntry(StateAvailability):
    year: int
    period: int
    indicators: CompactIndicators | None


class StateComparisonResult(Contract):
    year: int
    period: int
    annex: Literal["RREO-Anexo 01"]
    methodology: Literal["rreo-anexo01-excluding-intra-v1"]
    available_count: int
    states: list[ComparisonEntry]


class StateHistoryResult(Contract):
    uf: str
    year: int
    period: int
    annex: Literal["RREO-Anexo 01"]
    methodology: Literal["rreo-anexo01-excluding-intra-v1"]
    bimesters: list[ComparisonEntry]
    years: list[ComparisonEntry]


class ClassificationOption(Contract):
    code: str
    label: str


class ClassificationFacet(Contract):
    truncated: bool
    options: list[ClassificationOption]


class FederalExplore(ReadResult):
    amounts_brl: Amounts
    group_by: str
    stage: str
    filters: dict[str, str]
    group_count: int
    limit: int
    offset: int
    facets: dict[str, ClassificationFacet]
    groups: list[BudgetFunction]


class StateFunctionAmounts(Contract):
    approved: str | None
    authorized: str | None
    committed: str | None
    liquidated: str | None


class StateFunctionSubrow(Contract):
    label: str
    amounts_brl: StateFunctionAmounts


class StateFunctionRow(StateFunctionSubrow):
    code: str
    subfunctions: list[StateFunctionSubrow]
    subfunctions_reconciled: dict[str, bool]


class StateFunctionReport(ReadResult):
    methodology: Literal["rreo-anexo02-excluding-intra-v1"]
    totals_brl: StateFunctionAmounts
    functions: list[StateFunctionRow]


class StateNatureAmounts(StateFunctionAmounts):
    paid: str | None


class StateNatureRow(Contract):
    code: str
    label: str
    amounts_brl: StateNatureAmounts


class StateNatureReport(ReadResult):
    methodology: Literal["rreo-anexo01-gnd-excluding-intra-v1"]
    groups: list[StateNatureRow]


class FederalOptions(ClassificationFacet):
    dimension: str
    version: str
