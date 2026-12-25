from decimal import Decimal
import unittest

from ploa.domain.budget import BudgetLine, Publication, summarize


class BudgetDomainTests(unittest.TestCase):
    def setUp(self):
        self.publication = Publication("fixture-v1", "BR", 2027, "fixture://budget")
        self.other = Publication("fixture-v2", "BR", 2027, "fixture://budget")

    def line(self, key, publication=None, **values):
        return BudgetLine(publication or self.publication, key, **values)

    def test_stages_are_independent_and_exact(self):
        rows = [
            self.line("a", approved=Decimal("0.10"), paid=Decimal("0.05")),
            self.line("b", approved=Decimal("0.20"), paid=Decimal("0.06")),
        ]
        result = summarize(self.publication, rows)
        self.assertEqual(result["approved"], Decimal("0.30"))
        self.assertEqual(result["paid"], Decimal("0.11"))
        self.assertIsNone(result["committed"])

    def test_missing_is_not_zero_and_prevents_partial_total(self):
        rows = [self.line("a", paid=Decimal("0")), self.line("b")]
        self.assertIsNone(summarize(self.publication, rows)["paid"])
        self.assertEqual(summarize(self.publication, rows[:1])["paid"], Decimal("0"))
        self.assertIsNone(summarize(self.publication, [])["paid"])

    def test_reject_duplicate_line_in_same_publication(self):
        with self.assertRaises(ValueError):
            summarize(self.publication, [self.line("a"), self.line("a")])

    def test_reject_mixing_publications(self):
        with self.assertRaises(ValueError):
            summarize(self.publication, [self.line("a", self.other)])

    def test_reject_binary_float_and_nonfinite_money(self):
        for value in (0.1, Decimal("NaN"), Decimal("Infinity")):
            with self.subTest(value=value), self.assertRaises(ValueError):
                self.line("a", paid=value)

    def test_negative_adjustment_is_not_silently_discarded(self):
        rows = [self.line("a", paid=Decimal("120")), self.line("b", paid=Decimal("-20"))]
        self.assertEqual(summarize(self.publication, rows)["paid"], Decimal("100"))
