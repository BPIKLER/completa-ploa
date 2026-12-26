import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path

from fastapi.testclient import TestClient

from ploa.adapters.analytics.catalog import Catalog, stage_siop, stage_rreo
from ploa.adapters.analytics.publications import PublicationRegistry, PublicationNotFound
from ploa.adapters.http import create_app
from ploa.adapters.rate_limit import RateLimiter
from test_sources import parquet_rows, siop_fetch, page, report_item


class PublicAPIContractTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.catalog = Catalog(Path(self.tmp.name))
        self.registry = PublicationRegistry(self.catalog)
        self.v1 = stage_siop(self.catalog, 2025, fetch=siop_fetch(parquet_rows([
            {"valor_dotacao_inicial":Decimal("100.10"), "valor_pago":Decimal("30.05")}
        ])))
        self.v2 = stage_siop(self.catalog, 2025, fetch=siop_fetch(parquet_rows([
            {"valor_dotacao_inicial":Decimal("200.20"), "valor_pago":Decimal("40.05")}
        ])))
        self.client = TestClient(create_app(catalog_root=self.catalog.root, allow_synthetic=True,
                                           limiter=RateLimiter(per_client_rate=100, per_client_burst=100,
                                                               global_rate=1000, global_burst=1000)))
        self.addCleanup(self.client.close)

    def review(self, version, publish=True):
        self.registry.approve(version, reviewer="TEST", review_reference="fixture:test-review", reason="Teste automatizado",
                              allow_synthetic=True)
        if publish:
            self.registry.activate(version, allow_synthetic=True)

    def test_candidate_and_approved_but_unactivated_not_public(self):
        self.assertEqual(self.client.get("/api/v1/federal/2025/overview").status_code, 404)
        self.assertEqual(self.client.get(f"/api/v1/publications/{self.v1}").status_code, 404)
        self.review(self.v1, publish=False)
        self.assertEqual(self.client.get(f"/api/v1/federal/2025/overview?version={self.v1}").status_code, 404)
        self.assertEqual(self.client.get("/api/v1/publications").json()["items"], [])

    def test_activate_requires_review_and_synthetic_requires_explicit_permission(self):
        with self.assertRaises(PublicationNotFound):
            self.registry.activate(self.v1, allow_synthetic=True)
        with self.assertRaises(ValueError):
            self.registry.approve(self.v1, reviewer="TEST", review_reference="fixture:test", reason="test")
        self.review(self.v1)
        production_client = TestClient(create_app(catalog_root=self.catalog.root))
        self.addCleanup(production_client.close)
        self.assertEqual(production_client.get("/api/v1/publications").json()["items"], [])
        self.assertEqual(production_client.get("/api/v1/federal/2025/overview").status_code, 404)

    def test_public_read_version_and_provenance(self):
        self.review(self.v1)
        response = self.client.get("/api/v1/federal/2025/overview")
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["status"], "published")
        self.assertTrue(result["synthetic"])
        self.assertEqual(result["version"], self.v1)
        self.assertEqual(result["amounts_brl"]["approved"], "100.10")
        self.assertEqual(response.headers["cache-control"], "no-store")
        details = self.client.get(f"/api/v1/publications/{self.v1}").json()
        self.assertEqual(details["publication"]["id"], result["publication"]["id"])
        self.assertEqual(len(details["captures"]), 2)
        self.assertNotIn("filename", details["captures"][0])
        self.assertNotIn("reviewer", details)

    def test_activation_preserves_historical_version(self):
        self.review(self.v1)
        self.review(self.v2)
        active = self.client.get("/api/v1/federal/2025/overview").json()
        old = self.client.get(f"/api/v1/federal/2025/overview?version={self.v1}").json()
        self.assertEqual(active["version"], self.v2)
        self.assertEqual(old["amounts_brl"]["approved"], "100.10")
        indexed = self.client.get("/api/v1/publications").json()["items"]
        self.assertEqual({r["version"] for r in indexed}, {self.v1,self.v2})
        self.assertEqual([r["version"] for r in indexed if r["active"]], [self.v2])

    def test_validation_and_wrong_scope(self):
        self.review(self.v1)
        self.assertEqual(self.client.get("/api/v1/federal/2025/overview?function=invalid").status_code, 422)
        self.assertEqual(self.client.get(f"/api/v1/federal/2024/overview?version={self.v1}").status_code, 404)
        self.assertEqual(self.client.get("/api/v1/states/XX/2025/rreo/6/cells").status_code, 422)
        self.assertEqual(self.client.get("/api/v1/states/PR/2025/rreo/7/cells").status_code, 422)

    def test_rreo_cells_and_version_pagination(self):
        version = stage_rreo(self.catalog, 2025, "PR", 6, fetch=lambda *_:page([
            report_item(), report_item(coluna="Outro", valor=None)
        ]))
        self.review(version)
        result = self.client.get("/api/v1/states/PR/2025/rreo/6/cells?limit=1&offset=1").json()
        self.assertEqual(result["version"], version)
        self.assertEqual(result["row_count"], 2)
        self.assertIsNone(result["cells"][0]["value"])
        self.assertNotIn("amounts_brl", result)
        self.assertEqual(self.client.get("/api/v1/states/PR/2025/rreo/6/cells?limit=500").status_code, 422)

    def test_state_coverage_is_complete_scoped_and_only_active(self):
        def stage(uf, ibge, value, period=6):
            return stage_rreo(self.catalog, 2025, uf, period, fetch=lambda *_:page([
                report_item(uf=uf, cod_ibge=ibge, periodo=period, valor=value)
            ]))
        old=stage("PR",41,1)
        current=stage("PR",41,2)
        self.review(old)
        self.review(current)
        self.review(stage("SP",35,3),publish=False)
        self.review(stage("SC",42,4,period=5))
        response=self.client.get("/api/v1/states/2025/rreo/6/coverage")
        self.assertEqual(response.status_code,200)
        payload=response.json()
        self.assertEqual((payload["year"],payload["period"],payload["available_count"]),(2025,6,1))
        self.assertEqual(len(payload["states"]),27)
        entries={item["uf"]:item for item in payload["states"]}
        self.assertEqual(len(entries),27)
        self.assertEqual(entries["PR"]["version"],current)
        self.assertEqual(entries["PR"]["status"],"available")
        self.assertTrue(entries["PR"]["synthetic"])
        for uf in ("SP","SC","DF"):
            self.assertEqual(entries[uf]["status"],"unavailable")
            self.assertIsNone(entries[uf]["version"])
            self.assertIsNone(entries[uf]["row_count"])
        self.assertEqual(response.headers["cache-control"],"no-store")
        production=TestClient(create_app(catalog_root=self.catalog.root))
        self.addCleanup(production.close)
        response=production.get("/api/v1/states/2025/rreo/6/coverage")
        self.assertEqual(response.json()["available_count"],0)
        self.assertNotIn(current,response.text)
        self.assertIn("s-maxage=300",response.headers["cache-control"])
        etag=response.headers["etag"]
        self.assertEqual(production.get("/api/v1/states/2025/rreo/6/coverage",headers={"If-None-Match":etag}).status_code,304)

    def test_state_coverage_cache_bounded_revision_and_expiry(self):
        from unittest.mock import patch
        from ploa.adapters.analytics.result_cache import ByteTTLCache
        from ploa.adapters.analytics.catalog import CatalogError
        now=[0.0]
        reader=PublicationRegistry(self.catalog,coverage_cache=ByteTTLCache(max_bytes=512*1024,max_entries=32,ttl_seconds=15,clock=lambda:now[0]))
        first=stage_rreo(self.catalog,2025,"PR",6,fetch=lambda *_:page([report_item(valor="1.00")]))
        self.review(first)
        with patch.object(reader,"_manifest",wraps=reader._manifest) as read:
            a=reader.state_coverage(2025,6,allow_synthetic=True)
            b=reader.state_coverage(2025,6,allow_synthetic=True)
            self.assertEqual(a,b)
            self.assertEqual(read.call_count,1)
            b["states"].clear()
            self.assertEqual(len(reader.state_coverage(2025,6,allow_synthetic=True)["states"]),27)
            second=stage_rreo(self.catalog,2025,"PR",6,fetch=lambda *_:page([report_item(valor="2.00")]))
            self.review(second)
            updated=reader.state_coverage(2025,6,allow_synthetic=True)
            self.assertEqual(next(item for item in updated["states"] if item["uf"]=="PR")["version"],second)
            self.assertEqual(read.call_count,2)
            self.catalog.load(second).path.unlink()  # somente fixture temporária
            now[0]=16.0
            with self.assertRaises(CatalogError):
                reader.state_coverage(2025,6,allow_synthetic=True)
            self.assertEqual(read.call_count,3)

    def test_state_coverage_rejects_invalid_or_unconfigured(self):
        self.assertEqual(self.client.get("/api/v1/states/2025/rreo/7/coverage").status_code,422)
        response=TestClient(create_app()).get("/api/v1/states/2025/rreo/6/coverage")
        self.assertEqual(response.status_code,503)
        self.assertEqual(response.headers["cache-control"],"no-store")

    def test_concurrent_reads_are_consistent(self):
        self.review(self.v1)
        with ThreadPoolExecutor(max_workers=8) as executor:
            results = list(executor.map(lambda _:self.client.get("/api/v1/federal/2025/overview"), range(20)))
        self.assertTrue(all(r.status_code == 200 and r.json()["version"] == self.v1 for r in results))
        self.assertTrue(all(r.json()["amounts_brl"]["approved"] == "100.10" for r in results))

    def test_tampered_original_fails_closed(self):
        self.review(self.v1)
        self.client.get("/api/v1/federal/2025/overview")
        path = self.catalog.load(self.v1).path
        data = path.read_bytes()
        path.write_bytes(data[:-1] + bytes([data[-1] ^ 1]))
        response = self.client.get("/api/v1/federal/2025/overview")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.headers["cache-control"],"no-store")

    def test_read_only_routes(self):
        self.review(self.v1)
        self.assertEqual(self.client.post("/api/v1/publications",json={}).status_code, 405)

    def test_not_configured_status(self):
        self.assertEqual(TestClient(create_app()).get("/api/v1/status").json()["status"],"not_configured")
        self.assertEqual(TestClient(create_app()).get("/api/v1/federal/2025/overview").status_code,503)


class RateLimitTests(unittest.TestCase):
    def test_non_spoofable_and_retry(self):
        now = [0.0]
        limiter = RateLimiter(per_client_rate=1, per_client_burst=2, global_rate=10, global_burst=10, clock=lambda:now[0])
        c = TestClient(create_app(limiter=limiter))
        self.addCleanup(c.close)
        self.assertEqual(c.get("/api/v1/status",headers={"X-Forwarded-For":"1.2.3.4"}).status_code,200)
        self.assertEqual(c.get("/api/v1/status",headers={"X-Forwarded-For":"2.3.4.5"}).status_code,200)
        denied = c.get("/api/v1/status",headers={"X-Forwarded-For":"3.4.5.6"})
        self.assertEqual(denied.status_code,429)
        self.assertEqual(denied.headers["retry-after"],"1")
        self.assertEqual(denied.headers["cache-control"],"no-store")
        now[0] = 1.0
        self.assertEqual(c.get("/api/v1/status").status_code,200)

    def test_global_limit_bounds_rotating_clients(self):
        limiter = RateLimiter(per_client_rate=1, per_client_burst=2, global_rate=1, global_burst=2,max_clients=2)
        self.assertIsNone(limiter.check("a"))
        self.assertIsNone(limiter.check("b"))
        self.assertGreater(limiter.check("c"),0)
        self.assertLessEqual(limiter.client_count,2)


class HttpCacheTests(unittest.TestCase):
    def test_etag_304_and_no_store(self):
        from fastapi import Request
        from ploa.adapters.http import cached_response
        def request(headers=()):
            return Request({"type":"http","method":"GET","headers":list(headers)})
        # Exercita contrato HTTP sem promover nenhuma publicação oficial.
        payload={"version":"test","amount":"0.10"}
        first=cached_response(request(),payload,cacheable=True)
        self.assertEqual(first.status_code,200)
        self.assertIn("s-maxage=300",first.headers["cache-control"])
        etag=first.headers["etag"]
        second=cached_response(request([(b"if-none-match",("W/"+etag).encode())]),payload,cacheable=True)
        self.assertEqual(second.status_code,304)
        self.assertEqual(second.body,b"")
        self.assertEqual(second.headers["etag"],etag)
        changed=cached_response(request([(b"if-none-match",etag.encode())]),{"version":"next"},cacheable=True,explicit=True)
        self.assertEqual(changed.status_code,200)
        self.assertNotEqual(changed.headers["etag"],etag)
        self.assertIn("max-age=3600",changed.headers["cache-control"])
        synthetic=cached_response(request([(b"if-none-match",etag.encode())]),payload,cacheable=False)
        self.assertEqual(synthetic.status_code,200)
        self.assertNotIn("etag",synthetic.headers)
        self.assertEqual(synthetic.headers["cache-control"],"no-store")


class ReviewAuditTests(unittest.TestCase):
    def test_review_is_immutable_and_reactivation_audited(self):
        with tempfile.TemporaryDirectory() as tmp:
            catalog=Catalog(Path(tmp))
            registry=PublicationRegistry(catalog)
            versions=[stage_siop(catalog,2025,fetch=siop_fetch(parquet_rows([
                        {"valor_pago":Decimal(value)}
                    ]))) for value in ("1","2")]
            for v in versions:
                registry.approve(v,reviewer="TEST",review_reference="fixture:test",reason="test",allow_synthetic=True)
                registry.activate(v,allow_synthetic=True)
            with self.assertRaises(ValueError):
                registry.approve(versions[0],reviewer="another",review_reference="fixture:test",reason="test",allow_synthetic=True)
            registry.activate(versions[0],allow_synthetic=True)
            data=registry._read()
            self.assertEqual([e["version"] for e in data["activations"]], [*versions,versions[0]])
            self.assertEqual(registry.resolve(version=versions[1],allow_synthetic=True)["active"],False)
            self.assertEqual(registry.resolve(version=versions[0],allow_synthetic=True)["active"],True)
