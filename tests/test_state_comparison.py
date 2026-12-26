"""Comparação e série: recortes equivalentes, versões imutáveis, cache descartável."""
from unittest import TestCase
from unittest.mock import patch
from pathlib import Path
import json
import tempfile
from fastapi.testclient import TestClient
from ploa.adapters.analytics.catalog import Catalog, CatalogError, stage_rreo, _json_bytes
from ploa.adapters.analytics.engine import AnalyticsEngine
from ploa.adapters.analytics.publications import PublicationRegistry
from ploa.adapters.analytics.result_cache import ByteTTLCache
from ploa.adapters.http import create_app
from ploa.adapters.rate_limit import RateLimiter
from ploa.adapters.sources.siconfi import STATES
from ploa.domain.state_indicators import METRICS
from ploa.application.state_comparison import StateComparison
from test_sources import report_item, page


class ComparisonTests(TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.catalog=Catalog(Path(self.tmp.name));self.registry=PublicationRegistry(self.catalog)
        self.engine=AnalyticsEngine(self.catalog)
        self.client=TestClient(create_app(catalog_root=self.catalog.root,allow_synthetic=True,
            limiter=RateLimiter(per_client_rate=100,per_client_burst=100,global_rate=100,global_burst=100)))
        self.addCleanup(self.client.close)

    def stage(self,uf='PR',year=2025,period=5,paid='60.05',publish=True,legacy=False):
        values=['90.00','100.00','110.00','80.00','100.00','90.00','75.00',paid]
        items=[report_item(exercicio=year,uf=uf,cod_ibge=STATES[uf],periodo=period,rotulo='Padrão',
                           cod_conta=m.code,conta=m.account,coluna=m.column,valor=v) for m,v in zip(METRICS.values(),values)]
        version=stage_rreo(self.catalog,year,uf,period,fetch=lambda *_:page(items))
        if legacy:
            path=self.catalog.root/version/'manifest.json';m=json.loads(path.read_bytes());m.pop('indicator_projection');path.write_bytes(_json_bytes(m))
        if publish:
            self.registry.approve(version,reviewer='TEST',review_reference='fixture:comparison',reason='Synthetic',allow_synthetic=True)
            self.registry.activate(version,allow_synthetic=True)
        return version

    def test_read_model_cold_compare_does_not_open_duckdb_and_excludes_unpublished(self):
        pr=self.stage();sp=self.stage('SP',paid='0.00');self.stage('SC',publish=False);self.stage('MG',period=6)
        service=StateComparison(self.registry,self.engine)
        with patch.object(self.engine,'_connection',side_effect=AssertionError('comparison must not scan prepared partitions')):
            body=service.comparison(2025,5,allow_synthetic=True)
        rows={x['uf']:x for x in body['states']};self.assertEqual(len(rows),27)
        self.assertEqual(body['available_count'],2)
        self.assertEqual(rows['PR']['version'],pr);self.assertEqual(rows['SP']['version'],sp)
        self.assertEqual(rows['PR']['indicators']['metrics']['expense_paid']['value'],'60.05')
        self.assertEqual(rows['SP']['indicators']['metrics']['expense_paid']['value'],'0.00')
        for uf in ('SC','MG','AC'):
            self.assertEqual(rows[uf]['status'],'unavailable');self.assertIsNone(rows[uf]['indicators'])
        self.assertEqual(service.comparison(2025,5,allow_synthetic=False)['available_count'],0)

    def test_snapshot_and_cache_invalidation_on_activation_and_expiry(self):
        old=self.stage();clock=[0.];cache=ByteTTLCache(max_bytes=512*1024,max_entries=16,ttl_seconds=15,clock=lambda:clock[0])
        service=StateComparison(self.registry,self.engine,cache=cache)
        a=service.comparison(2025,5,allow_synthetic=True)
        a['states'].clear();self.assertEqual(len(service.comparison(2025,5,allow_synthetic=True)['states']),27)
        self.assertEqual(cache.stats()['hits'],1)
        new=self.stage(paid='70.00');data=service.comparison(2025,5,allow_synthetic=True)
        self.assertEqual(next(x for x in data['states'] if x['uf']=='PR')['version'],new)
        self.assertNotEqual(old,new)
        (self.catalog.root/new/'report.parquet').unlink()
        clock[0]=16
        with self.assertRaises(CatalogError): service.comparison(2025,5,allow_synthetic=True)

    def test_legacy_fallback_and_shared_indicator_cache(self):
        version=self.stage(legacy=True)
        with patch.object(self.engine,'_query_indicators',wraps=self.engine._query_indicators) as query:
            first=self.engine.state_summary(version);other=self.engine.rreo(version,limit=1)['indicators'];third=self.engine.rreo(version,account='missing')['indicators']
            self.assertEqual(first,other);self.assertEqual(first,third);self.assertEqual(query.call_count,1)
        self.assertEqual(self.engine.indicator_cache.stats()['entries'],1)

    def test_projection_tampered_before_review_is_rejected(self):
        version=self.stage(publish=False);path=self.catalog.root/version/'manifest.json';m=json.loads(path.read_bytes())
        m['indicator_projection']['metrics']['expense_paid']['value']='999.00';path.write_bytes(_json_bytes(m))
        with self.assertRaises(CatalogError):self.registry.approve(version,reviewer='TEST',review_reference='fixture:test',reason='Synthetic',allow_synthetic=True)

    def test_history_keeps_accumulated_periods_and_equal_bimester_years(self):
        b1=self.stage(period=1,paid='10.00');b5=self.stage();b6=self.stage(period=6,paid='75.00');next_year=self.stage(year=2026,paid='95.00')
        self.stage('SP',period=2,paid='100.00')
        r=self.client.get('/api/v1/states/PR/2025/rreo/5/history');self.assertEqual(r.status_code,200,r.text)
        h=r.json();self.assertEqual([x['period'] for x in h['bimesters']],list(range(1,7)))
        self.assertEqual([x['version'] for x in h['bimesters']],[b1,None,None,None,b5,b6])
        self.assertEqual([x['version'] for x in h['years']],[b5,next_year]);self.assertEqual([x['period'] for x in h['years']],[5,5])
        self.assertEqual(h['bimesters'][4]['indicators']['metrics']['expense_paid']['value'],'60.05')
        self.assertEqual(r.headers['Cache-Control'],'no-store')
        self.assertEqual(self.client.get('/api/v1/states/ZZ/2025/rreo/5/history').status_code,422)
        comparison=self.client.get('/api/v1/states/2025/rreo/5/comparison');self.assertEqual(comparison.status_code,200)
        self.assertEqual(comparison.json()['available_count'],1)
        with TestClient(create_app(catalog_root=self.catalog.root)) as public:
            c=public.get('/api/v1/states/2025/rreo/5/comparison');self.assertEqual(c.json()['available_count'],0)
            self.assertEqual(public.get('/api/v1/states/2025/rreo/5/comparison',headers={'If-None-Match':c.headers['etag']}).status_code,304)
