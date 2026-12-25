"""Somente dados artificiais para validar o contrato da aplicação."""
from decimal import Decimal

from ploa.domain.budget import BudgetLine, Publication

FIXTURE = Publication("synthetic-v1", "TEST", 2027, "fixture://synthetic-v1")


class SyntheticBudgetReader:
    def read(self, publication: Publication):
        if publication != FIXTURE:
            raise ValueError("Publicação sintética desconhecida")
        return (
            BudgetLine(publication, "test-001", approved=Decimal("100.10"), paid=Decimal("20")),
            BudgetLine(publication, "test-002", approved=Decimal("200.20"), paid=Decimal("30")),
        )
