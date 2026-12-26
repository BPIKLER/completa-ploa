"""Domínio: recorte comparável do balanço estadual, jamais soma de células."""
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from ploa.adapters.analytics.catalog import Catalog, stage_rreo
from ploa.adapters.analytics.engine import AnalyticsEngine
from ploa.adapters.analytics.publications import PublicationRegistry
from ploa.adapters.http import create_app
from ploa.domain.state_indicators import indicators
from test_sources import report_item, page

RECEIPT='ReceitasExcetoIntraOrcamentarias'
EXPENSE='DespesasExcetoIntraOrcamentarias'
RECEIPT_LABEL='RECEITAS (EXCETO INTRA-ORÇAMENTÁRIAS) (I)'
EXPENSE_LABEL='DESPESAS (EXCETO INTRA-ORÇAMENTÁRIAS) (VIII)'

def cell(code, column, value, **extra):
    return {'anexo':'RREO-Anexo 01','rotulo':'Padrão','cod_conta':code,'conta':RECEIPT_LABEL if code==RECEIPT else EXPENSE_LABEL,
            'coluna':column,'value':value,**extra}


def cells():
    return [cell(RECEIPT,'PREVISÃO INICIAL','90.00'),cell(RECEIPT,'PREVISÃO ATUALIZADA (a)','100.00'),
            cell(RECEIPT,'Até o Bimestre (c)','110.10'),cell(EXPENSE,'DOTAÇÃO INICIAL (d)','80.00'),
            cell(EXPENSE,'DOTAÇÃO ATUALIZADA (e)','100.00'),cell(EXPENSE,'DESPESAS EMPENHADAS ATÉ O BIMESTRE (f)','90.00'),
            cell(EXPENSE,'DESPESAS LIQUIDADAS ATÉ O BIMESTRE (h)','75.00'),cell(EXPENSE,'DESPESAS PAGAS ATÉ O BIMESTRE (j)','60.05')]

class StateIndicatorsTests(unittest.TestCase):
    def test_exact_rows_and_accumulated_execution(self):
        data=cells()+[cell('TotalReceitas','Até o Bimestre (c)','1000000.00'),cell(RECEIPT,'No Bimestre (b)','999.00'),cell(RECEIPT,'% (c/a)','999.00')]
        result=indicators(2025,data)
        self.assertEqual(result['metrics']['revenue_realized']['value'],'110.10')
        self.assertEqual(result['metrics']['expense_paid']['value'],'60.05')
        self.assertEqual(result['metrics']['expense_paid']['column'],'DESPESAS PAGAS ATÉ O BIMESTRE (j)')
        self.assertEqual(result['percentages'],{'revenue_realized':'110.1','expense_committed':'90.0','expense_liquidated':'75.0','expense_paid':'60.1'})

    def test_missing_null_zero_and_invalid_are_distinct(self):
        data=[cell(RECEIPT,'PREVISÃO INICIAL','0'),cell(RECEIPT,'PREVISÃO ATUALIZADA (a)',None),
              cell(RECEIPT,'Até o Bimestre (c)','10.001')]
        result=indicators(2025,data)
        for key, status in [('revenue_initial','available'),('revenue_updated','null_value'),('revenue_realized','invalid_amount'),('expense_paid','missing')]:
            self.assertEqual(result['metrics'][key]['status'],status)
        self.assertEqual(result['metrics']['revenue_initial']['value'],'0.00')
        self.assertIsNone(result['percentages']['revenue_realized'])

    def test_ambiguous_wrong_identity_and_unsupported_year(self):
        data=cells()+[cell(RECEIPT,'Até o Bimestre (c)','100.00',rotulo='Outro')]
        data[3]['conta']='DESPESAS'
        result=indicators(2025,data)
        self.assertEqual(result['metrics']['revenue_realized']['status'],'ambiguous')
        self.assertEqual(result['metrics']['expense_initial']['status'],'unexpected_identity')
        self.assertIsNone(result['metrics']['revenue_realized']['value'])
        self.assertTrue(all(x['status']=='unsupported_year' for x in indicators(2024,data)['metrics'].values()))

    def test_denominators_and_exact_rounding(self):
        data=cells();data[1]['value']='0';data[4]['value']='9007199254740993.00';data[7]['value']='9007199254740993.01';data[5]['value']='-1.00'
        result=indicators(2025,data)
        self.assertIsNone(result['percentages']['revenue_realized'])
        self.assertIsNone(result['percentages']['expense_committed'])
        self.assertEqual(result['percentages']['expense_paid'],'100.0')
        self.assertEqual(result['metrics']['expense_paid']['value'],'9007199254740993.01')

    def test_duckdb_and_api_independent_of_filter_and_version(self):
        with tempfile.TemporaryDirectory() as root:
            catalog=Catalog(Path(root));registry=PublicationRegistry(catalog)
            def stage(rows):
                return stage_rreo(catalog,2025,'PR',6,fetch=lambda *_:page([report_item(**{**{k:v for k,v in x.items() if k!='value'},'valor':x['value']}) for x in rows]))
            original=stage(cells())
            updated=cells();updated[7]['value']='10.00';new=stage(updated)
            for version in (original,new):
                registry.approve(version,reviewer='TEST',review_reference='fixture:test',reason='Synthetic test',allow_synthetic=True)
                registry.activate(version,allow_synthetic=True)
            engine=AnalyticsEngine(catalog)
            a=engine.rreo(original,limit=1)['indicators']
            self.assertEqual(a,engine.rreo(original,account='missing',offset=1)['indicators'])
            self.assertEqual(a['metrics']['expense_paid']['value'],'60.05')
            with TestClient(create_app(catalog_root=catalog.root,allow_synthetic=True)) as http:
                current=http.get('/api/v1/states/PR/2025/rreo/6/cells?account=missing').json()
                historic=http.get('/api/v1/states/PR/2025/rreo/6/cells',params={'version':original}).json()
                self.assertEqual(current['row_count'],0)
                self.assertEqual(current['indicators']['metrics']['expense_paid']['value'],'10.00')
                self.assertEqual(historic['indicators'],a)
                self.assertEqual(http.get('/api/v1/states/SP/2025/rreo/6/cells',params={'version':original}).status_code,404)
            with TestClient(create_app(catalog_root=catalog.root)) as public:
                self.assertEqual(public.get('/api/v1/states/PR/2025/rreo/6/cells').status_code,404)
