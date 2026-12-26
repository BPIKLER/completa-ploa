from decimal import Decimal
import tempfile
import unittest
from fastapi.testclient import TestClient
from ploa.adapters.analytics.catalog import Catalog, stage_siop, stage_rreo
from ploa.adapters.analytics.engine import AnalyticsEngine
from ploa.adapters.analytics.classifications import explore
from ploa.adapters.analytics.publications import PublicationRegistry
from ploa.adapters.http import create_app
from ploa.domain.state_functions import ANNEX, LABEL, ACCOUNT, TOTAL, COLUMNS, functions
from ploa.domain.state_nature import nature, GROUPS, COLUMNS as NATURE_COLUMNS
from test_sources import parquet_rows, siop_fetch, report_item, page

class ClassificationTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.c=Catalog(self.temp.name)
        raw=parquet_rows([
            {"funcao_codigo":"10","funcao_descricao":"Saúde","subfuncao_codigo":"301","grupo_natureza_despesa_codigo":"4","valor_pago":Decimal("10.00")},
            {"funcao_codigo":"10","funcao_descricao":"Saúde","subfuncao_codigo":"302","grupo_natureza_despesa_codigo":"1","valor_pago":Decimal("20.00")},
            {"funcao_codigo":"12","funcao_descricao":"Educação","subfuncao_codigo":"301","grupo_natureza_despesa_codigo":"4","valor_pago":Decimal("30.00")},
        ])
        self.v=stage_siop(self.c,2025,fetch=siop_fetch(raw))
        self.engine=AnalyticsEngine(self.c)
    def activate(self,version):
        reg=PublicationRegistry(self.c)
        reg.approve(version,reviewer="test",review_reference="test",reason="synthetic",allow_synthetic=True)
        reg.activate(version,allow_synthetic=True)
    def test_intersection_and_totals(self):
        r=explore(self.engine,self.v,filters={"function":"10","nature":"4"},group_by="subfunction")
        self.assertEqual(r["row_count"],1)
        self.assertEqual(r["amounts_brl"]["paid"],"10.00")
        self.assertEqual(r["groups"][0]["code"],"301")
        self.assertEqual({o["code"] for o in r["facets"]["nature"]["options"]},{"1","4"})
        self.assertEqual(explore(self.engine,self.v)["amounts_brl"]["paid"],"60.00")
        self.assertEqual(explore(self.engine,self.v,filters={"function":"99"})["amounts_brl"]["paid"],None)
    def test_reject_injection_and_paging(self):
        with self.assertRaises(ValueError): explore(self.engine,self.v,group_by="paid;drop table")
        with self.assertRaises(ValueError): explore(self.engine,self.v,filters={"nature":"4' OR 1=1"})
        r=explore(self.engine,self.v,limit=1,offset=1)
        self.assertEqual(r["group_count"],2)
        self.assertEqual(len(r["groups"]),1)
    def test_api_requires_published_version_and_rejects_duplicate_filters(self):
        with TestClient(create_app(catalog_root=self.c.root,allow_synthetic=True)) as client:
            path="/api/v1/federal/2025/explore"
            self.assertEqual(client.get(path).status_code,404)
            self.activate(self.v)
            self.assertEqual(client.get(path+"?function=10&nature=4").json()["amounts_brl"]["paid"],"10.00")
            self.assertEqual(client.get(path+"?function=10&function=12").status_code,422)
            self.assertEqual(client.get(path+"?group_by=arbitrary").status_code,422)
        with TestClient(create_app(catalog_root=self.c.root)) as client:
            self.assertEqual(client.get(path).status_code,404)
    def test_state_function_does_not_sum_parent_with_child(self):
        data=[]
        for column in COLUMNS.values():
            for title,val in [(TOTAL,"10"),("Saúde","10"),("Atenção Básica","4"),("FU10 - Demais Subfunções","6")]:
                data.append(report_item(anexo=ANNEX,rotulo=LABEL,cod_conta=ACCOUNT,coluna=column,conta=title,valor=val))
        v=stage_rreo(self.c,2025,"PR",6,annex=ANNEX,fetch=lambda *_:page(data))
        r=self.engine.state_functions(v)
        self.assertEqual(r["totals_brl"]["approved"],"10.00")
        self.assertEqual(r["functions"][0]["amounts_brl"]["approved"],"10.00")
        self.assertNotIn("paid",r["totals_brl"])
        self.assertEqual(len(r["functions"][0]["subfunctions"]),2)
        self.activate(v)
        with TestClient(create_app(catalog_root=self.c.root,allow_synthetic=True)) as client:
            self.assertEqual(client.get("/api/v1/states/PR/2025/rreo/6/functions").status_code,200)
            self.assertEqual(client.get("/api/v1/states/PR/2025/rreo/6/cells?version="+v).status_code,404)
    def test_missing_and_unreconciled_subfunctions(self):
        def make(title,v):
            return {"anexo":ANNEX,"rotulo":LABEL,"cod_conta":ACCOUNT,"coluna":COLUMNS["approved"],"conta":title,"value":v}
        rows=[make(TOTAL,"10"),make("Saúde","10"),make("Atenção Básica","4")]
        r=functions(2025,rows)
        self.assertEqual(r["totals_brl"]["approved"],"10.00")
        self.assertFalse(r["functions"][0]["subfunctions_reconciled"]["approved"])
        self.assertEqual(r["functions"][0]["subfunctions"],[])
        self.assertEqual(functions(2025,rows[:1]+[make("Saúde","99")])["functions"],[])
    def test_state_nature_preserves_missing_values_and_ignores_intra(self):
        code,title,_=GROUPS["4"]
        rows=[{"anexo":"RREO-Anexo 01","rotulo":"Padrão","cod_conta":code,"coluna":NATURE_COLUMNS["paid"],"conta":title,"value":"7.03"}]
        rows.append({**rows[0],"cod_conta":code+"Intra","value":"10.00"})
        g=next(x for x in nature(2026,rows)["groups"] if x["code"]=="4")
        self.assertEqual(g["amounts_brl"]["paid"],"7.03")
        self.assertIsNone(g["amounts_brl"]["committed"])
