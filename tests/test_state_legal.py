"""Contrato documental piloto PR 2026; fixtures inventadas, não dados oficiais."""
import json
import tempfile
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from ploa.adapters.sources.common import SourceError
from ploa.adapters.sources.state_legal import (
    PR_2026, parse_pr_document, read_pr_document, extract_pdf_text,
)
from ploa.domain.state_legal import LegalBudget, reconcile, alongside_execution
from ploa.adapters.analytics.catalog import Catalog, CatalogError, stage_state_legal, compare_state_legal
from ploa.adapters.analytics.publications import PublicationRegistry

# Amounts intentionally small; fiscal deficit/surplus can differ, total must reconcile.
TEXT = """
Art. 1º Esta Lei estima a receita e fixa a despesa para o exercício
financeiro de 2026, no valor de R$ 1.000,00 (mil reais).
§ 1º Demonstrativo da Receita e Despesa (R$ 1,00)
Orçamento Receita Despesa Superávit/Déficit
Orçamento Fiscal 600,00 500,00 100,00
Orçamento do RPPS 200,00 300,00 - 100,00
Orçamento de Investimento 200,00 200,00 -
Total 1.000,00 1.000,00 -
§ 2º O superávit apurado...
Art. 2º A Receita Orçamentária Total dos Orçamentos Fiscal e do Regime
Próprio de Previdência Social - RPPS, é estimada em R$ 800,00.
Art. 3º A Despesa Orçamentária Total dos Orçamentos Fiscal e do Regime
Próprio de Previdência Social - RPPS é fixada em R$ 800,00.
"""
PLOA = "ANTEPROJETO DE LEI\n" + TEXT
LOA = "Lei 22.952 - 17 de dezembro de 2025\n" + TEXT
HTML = ("<html><head><meta charset='utf-8'></head><body><h1>Lei 22.952 - 17 de dezembro de 2025</h1>"
        "<script>Art. 1º falso 99.999,00</script>" + "<p>" + TEXT.replace("\n","</p><p>") + "</p></body></html>").encode()

class LegalTests(TestCase):
    def test_parser_preserves_scopes_and_exact_cents(self):
        p=parse_pr_document(PLOA,"PLOA")
        self.assertEqual(p.year,2026)
        self.assertEqual(p.uf,"PR")
        self.assertEqual(p.rows["consolidated"].expense,100000)
        self.assertEqual(p.rows["fiscal_rpps"].revenue,80000)
        self.assertEqual(p.rows["fiscal"].expense,50000)
        self.assertEqual(p.rows["rpps"].expense,30000)
        self.assertEqual(p.rows["investment"].expense,20000)

    def test_exact_anchors_and_reconciliation_are_required(self):
        for text in [PLOA.replace("2026","2025"), PLOA.replace("ANTEPROJETO DE LEI","LOA"), PLOA.replace("300,00 -","301,00 -"),
                     PLOA.replace("R$ 800,00.","R$ 801,00.",1), PLOA.replace("Orçamento de Investimento 200,00", "Orçamento de Investimento 200.00"),
                     PLOA.replace("Orçamento Fiscal 600,00 500,00","Orçamento Fiscal 600,00 500,00\nOrçamento Fiscal 600,00 500,00")]:
            with self.subTest(text=text[:100]), self.assertRaises(SourceError):
                parse_pr_document(text,"PLOA")

    def test_delta_only_same_jurisdiction_year_and_scope(self):
        proposal=parse_pr_document(PLOA,"PLOA")
        law=parse_pr_document(LOA.replace("600,00 500,00 100,00","600,00 510,00 90,00").replace("200,00 300,00 - 100,00","200,00 290,00 - 90,00"),"LOA")
        c=reconcile(proposal,law)
        self.assertEqual(c["difference_brl"]["fiscal"]["expense"],"10.00")
        self.assertEqual(c["difference_brl"]["rpps"]["expense"],"-10.00")
        self.assertEqual(c["difference_brl"]["consolidated"]["expense"],"0.00")
        with self.assertRaises(ValueError):reconcile(law,proposal)
        with self.assertRaises(ValueError):reconcile(proposal,LegalBudget("SP",2026,"LOA",law.rows,law.basis))
        with self.assertRaises(ValueError):reconcile(proposal,LegalBudget("PR",2025,"LOA",law.rows,law.basis))
        compare=alongside_execution(c,{"uf":"PR","year":2026,"period":5,"version":"dummy","indicators":{"methodology":"rreo-anexo01-excluding-intra-v1","metrics":{"expense_paid":{"value":"123.00"}}}})
        self.assertEqual(compare["execution"]["comparability"],"not_harmonized")
        self.assertNotIn("difference_brl",compare["execution"])
        self.assertNotIn("percentage_of_loa",compare["execution"])
        with self.assertRaises(ValueError):alongside_execution(c,{"uf":"SP","year":2026,"period":5,"version":"dummy","indicators":{}})

    def test_html_receipt_and_fixed_allowlist(self):
        fetch=lambda url,limit: HTML
        candidate,raw=read_pr_document("LOA",fetch=fetch)
        self.assertEqual(raw,HTML)
        self.assertEqual(candidate["captures"][0]["url"],PR_2026["LOA"]["url"])
        self.assertEqual(candidate["legal_projection"]["rows"]["consolidated"]["expense"],"1000.00")
        with self.assertRaises(SourceError):read_pr_document("other",fetch=fetch)
        with self.assertRaises(SourceError):read_pr_document("PLOA",fetch=fetch)
        with self.assertRaises(SourceError):extract_pdf_text(b"HTML not a PDF")

    def test_catalog_retains_bytes_and_rejects_publication(self):
        with tempfile.TemporaryDirectory() as tmp:
            cat=Catalog(Path(tmp))
            p_bytes=b"%PDF-1.7\nsynthetic only"
            with patch("ploa.adapters.sources.state_legal.extract_pdf_text",return_value=PLOA):
                p=stage_state_legal(cat,stage="PLOA",fetch=lambda *_:p_bytes)
            l=stage_state_legal(cat,stage="LOA",fetch=lambda *_:HTML)
            self.assertEqual(cat.load(p,verify=True).manifest["data_kind"],"synthetic")
            m=cat.load(l,verify=True).manifest
            self.assertEqual(m["source"],"STATE_LEGAL")
            self.assertEqual(m["annex"],"LOA")
            self.assertEqual((cat.root/l/"evidence-000.bin").read_bytes(),HTML)
            with patch("ploa.adapters.sources.state_legal.extract_pdf_text",return_value=PLOA):
                result=compare_state_legal(cat,p,l)
            self.assertEqual(result["comparison"]["difference_brl"]["consolidated"]["expense"],"0.00")
            self.assertEqual(result["versions"],{"PLOA":p,"LOA":l})
            with self.assertRaises(ValueError):PublicationRegistry(cat).approve(l,reviewer="test",review_reference="test",reason="test",allow_synthetic=True)
            # Alteração reconciliada do texto extraído não equivale ao manifesto.
            changed=PLOA.replace("600,00 500,00 100,00","600,00 510,00 90,00").replace("200,00 300,00 - 100,00","200,00 290,00 - 90,00")
            with patch("ploa.adapters.sources.state_legal.extract_pdf_text",return_value=changed), self.assertRaisesRegex(CatalogError,"Original legal"):
                compare_state_legal(cat,p,l)
            (cat.root/l/"evidence-000.bin").write_bytes(b"tampered")
            with patch("ploa.adapters.sources.state_legal.extract_pdf_text",return_value=PLOA), self.assertRaises(CatalogError):
                compare_state_legal(cat,p,l)

    def test_execution_is_separate_and_evidence_retained(self):
        from ploa.load_fixture import synthetic_rreo
        from ploa.adapters.analytics.catalog import stage_rreo
        with tempfile.TemporaryDirectory() as tmp:
            cat=Catalog(Path(tmp))
            with patch("ploa.adapters.sources.state_legal.extract_pdf_text",return_value=PLOA):
                p=stage_state_legal(cat,stage="PLOA",fetch=lambda *_:b"%PDF-1.7 test")
                l=stage_state_legal(cat,stage="LOA",fetch=lambda *_:HTML)
                r=stage_rreo(cat,2026,"PR",5,fetch=lambda *_:synthetic_rreo("PR",2026,5))
                result=compare_state_legal(cat,p,l,rreo=r)
            self.assertEqual(result["comparison"]["execution"]["comparability"],"not_harmonized")
            self.assertNotIn("percentage_of_loa",result["comparison"]["execution"])
            self.assertTrue(result["documents"]["RREO"]["captures"])
            self.assertEqual(PublicationRegistry(cat).status()["active_publications"],0)

    def test_disk_limit_preserves_no_partial_candidate(self):
        with tempfile.TemporaryDirectory() as tmp:
            cat=Catalog(Path(tmp),max_bytes=10)
            with self.assertRaises(CatalogError):stage_state_legal(cat,stage="LOA",fetch=lambda *_:HTML)
            self.assertEqual(cat.versions(),[])
