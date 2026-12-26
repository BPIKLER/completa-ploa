"""Documentos orçamentários legais: valores exatos e escopos explícitos.

Os cinco recortes se sobrepõem. Nunca somar as cinco linhas nem usar um
total legal como denominador de execução sem uma ponte contábil homologada.
"""
from dataclasses import dataclass
from types import MappingProxyType
from typing import Mapping
import re

BASIS = "pr-fiscal-rpps-investment-article1-v1"
SCOPES = ("fiscal", "rpps", "investment", "fiscal_rpps", "consolidated")
MAX_CENTS = 10**24 - 1


def money(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    whole, fraction = divmod(abs(cents), 100)
    return f"{sign}{whole}.{fraction:02d}"


def cents(value: str) -> int:
    if not isinstance(value,str) or not re.fullmatch(r"(?:0|[1-9][0-9]{0,21})\.[0-9]{2}", value):
        raise ValueError("Valor monetário não está no formato decimal canônico")
    return int(value.replace(".", ""))


@dataclass(frozen=True)
class Amounts:
    revenue: int
    expense: int

    def __post_init__(self):
        if any(type(v) is not int or not 0 <= v <= MAX_CENTS for v in (self.revenue,self.expense)):
            raise ValueError("Valor legal fora de faixa ou não inteiro em centavos")

    def __add__(self, other):
        return Amounts(self.revenue+other.revenue,self.expense+other.expense)

    def projection(self):
        return {"revenue":money(self.revenue),"expense":money(self.expense)}


@dataclass(frozen=True)
class LegalBudget:
    uf: str
    year: int
    stage: str
    rows: Mapping[str,Amounts]
    basis: str = BASIS

    def __post_init__(self):
        if not re.fullmatch(r"[A-Z]{2}",self.uf) or type(self.year) is not int or not 2000<=self.year<=2200:
            raise ValueError("Ente ou exercício inválido")
        if self.stage not in ("PLOA","LOA") or self.basis!=BASIS:
            raise ValueError("Documento ou base de comparação não homologada")
        rows=dict(self.rows)
        if set(rows)!=set(SCOPES) or not all(isinstance(v,Amounts) for v in rows.values()):
            raise ValueError("Conjunto de recortes legais incompleto ou divergente")
        if rows["fiscal"]+rows["rpps"]!=rows["fiscal_rpps"]:
            raise ValueError("Fiscal e RPPS não conciliam com os artigos 2 e 3")
        if rows["fiscal_rpps"]+rows["investment"]!=rows["consolidated"]:
            raise ValueError("Componentes não conciliam com o consolidado do artigo 1")
        object.__setattr__(self,"rows",MappingProxyType(rows))

    def projection(self):
        return {"uf":self.uf,"year":self.year,"stage":self.stage,"basis":self.basis,
                "rows":{name:self.rows[name].projection() for name in SCOPES}}

    @classmethod
    def from_projection(cls, projection):
        if not isinstance(projection,dict) or set(projection)!={"uf","year","stage","basis","rows"}:
            raise ValueError("Projeção legal inválida")
        rows=projection["rows"]
        if not isinstance(rows,dict) or any(not isinstance(v,dict) or set(v)!={"revenue","expense"} for v in rows.values()):
            raise ValueError("Projeção de valores inválida")
        return cls(projection["uf"],projection["year"],projection["stage"],
                   {k:Amounts(cents(v["revenue"]),cents(v["expense"])) for k,v in rows.items()},projection["basis"])


def reconcile(proposal: LegalBudget, law: LegalBudget) -> dict:
    if proposal.stage!="PLOA" or law.stage!="LOA" or (proposal.uf,proposal.year,proposal.basis)!=(law.uf,law.year,law.basis):
        raise ValueError("Proposta e lei precisam ter o mesmo ente, exercício e base")
    return {"uf":law.uf,"year":law.year,"basis":law.basis,"proposed_brl":proposal.projection()["rows"],
            "approved_brl":law.projection()["rows"],
            "difference_brl":{name:{
                "revenue":money(law.rows[name].revenue-proposal.rows[name].revenue),
                "expense":money(law.rows[name].expense-proposal.rows[name].expense)} for name in SCOPES}}


def alongside_execution(comparison: dict, execution: dict) -> dict:
    """Visão lado a lado, deliberadamente sem LOA menos RREO ou % de execução."""
    if (comparison["uf"],comparison["year"])!=(execution["uf"],execution["year"]):
        raise ValueError("Execução fora do ente ou exercício da comparação legal")
    if type(execution["period"]) is not int or not 1<=execution["period"]<=6 or not execution["version"]:
        raise ValueError("Recorte de execução inválido")
    if execution["indicators"].get("methodology")!="rreo-anexo01-excluding-intra-v1":
        raise ValueError("Método de execução incompatível")
    return {**comparison,"execution":{"period":execution["period"],"version":execution["version"],
            "comparability":"not_harmonized","reason":"Recortes legais e RREO I/VIII têm perímetros e exclusões diferentes",
            "indicators":execution["indicators"]}}
