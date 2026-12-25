import hashlib
import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path
from threading import Event, Lock
from time import sleep

from test_sources import parquet_rows, siop_fetch, report_item, page
from ploa.adapters.analytics.catalog import Catalog, CatalogError, stage_siop, stage_rreo
from ploa.adapters.analytics.engine import AnalyticsEngine
from ploa.adapters.analytics.result_cache import ByteTTLCache, CacheBusy


class CatalogEngineTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.catalog = Catalog(Path(self.temp.name), max_bytes=20 * 1024 * 1024)
        self.data = parquet_rows([
            {"valor_dotacao_inicial": Decimal("100.10"), "valor_autografo": Decimal("105.20")},
            {"elemento_despesa_codigo":"14", "valor_pago":Decimal("25.30"), "valor_projeto_lei":Decimal("80.00")},
            {"funcao_codigo":"02", "funcao_descricao":"Outra função", "valor_dotacao_inicial":Decimal("50.10")},
        ])
        self.version = stage_siop(self.catalog, 2025, fetch=siop_fetch(self.data))
        self.engine = AnalyticsEngine(self.catalog)

    def test_raw_parquet_preserved_only_once_and_manifest_reopens(self):
        directory = Path(self.temp.name) / self.version
        files = list(directory.glob("*.parquet"))
        self.assertEqual(len(files), 1)
        self.assertEqual(files[0].read_bytes(), self.data)
        loaded = Catalog(Path(self.temp.name)).load(self.version, verify=True)
        self.assertEqual(loaded.manifest["status"], "candidate")
        self.assertEqual(loaded.manifest["row_count"], 3)
        self.assertEqual(loaded.manifest["analytical"]["sha256"], hashlib.sha256(self.data).hexdigest())

    def test_idempotent_reingestion(self):
        first = self.catalog.usage_bytes()
        same = stage_siop(self.catalog, 2025, fetch=siop_fetch(self.data))
        self.assertEqual(same, self.version)
        self.assertEqual(self.catalog.usage_bytes(), first)

    def test_disk_budget_rejects_without_partial_version(self):
        other = Catalog(Path(self.temp.name) / "small", max_bytes=1)
        with self.assertRaises(CatalogError):
            stage_siop(other, 2025, fetch=siop_fetch(self.data))
        self.assertEqual(other.versions(), [])

    def test_duckdb_seven_stages_and_reconciliation(self):
        result = self.engine.siop(self.version)
        self.assertEqual(result["status"], "candidate")
        self.assertEqual(result["amounts_brl"]["approved"], "150.20")
        self.assertEqual(result["amounts_brl"]["congress_approved"], "105.20")
        self.assertEqual(result["amounts_brl"]["paid"], "25.30")
        self.assertEqual(result["row_count"], 3)
        self.assertEqual(len(result["functions"]), 2)
        function = self.engine.siop(self.version, function="01")
        self.assertEqual(function["amounts_brl"]["approved"], "100.10")
        self.assertEqual(function["amounts_brl"]["paid"], "25.30")
        empty = self.engine.siop(self.version, function="99")
        self.assertIsNone(empty["amounts_brl"]["paid"])
        self.assertEqual(empty["row_count"], 0)

    def test_cache_warm_and_version_isolation(self):
        first = self.engine.siop(self.version)
        self.engine.siop(self.version)
        self.assertEqual(self.engine.cache.stats()["hits"], 1)
        revised = parquet_rows([{"valor_dotacao_inicial": Decimal("222.22")}])
        new = stage_siop(self.catalog, 2025, fetch=siop_fetch(revised))
        self.assertNotEqual(new, self.version)
        self.assertEqual(self.engine.siop(new)["amounts_brl"]["approved"], "222.22")
        self.assertEqual(self.engine.siop(self.version), first)

    def test_tampering_detected_even_after_cache_hit(self):
        self.engine.siop(self.version)
        path = self.catalog.load(self.version).path
        data = path.read_bytes()
        path.write_bytes(data[:-1] + bytes([data[-1] ^ 1]))
        with self.assertRaises(CatalogError):
            self.engine.siop(self.version)

    def test_invalid_queries_rejected(self):
        with self.assertRaises(CatalogError):
            self.catalog.load("../etc/passwd")
        with self.assertRaises(ValueError):
            self.engine.siop(self.version, function="01' OR 1=1")

    def test_rreo_parquet_cell_pagination_retains_null_and_decimal(self):
        source = page([report_item(), report_item(coluna="Outro", valor="0.123456789123456789"),
                       report_item(coluna="Ausente", valor=None)])
        version = stage_rreo(self.catalog, 2025, "PR", 6, fetch=lambda *_: source)
        result = self.engine.rreo(version, limit=2)
        self.assertEqual(result["row_count"], 3)
        self.assertEqual(len(result["cells"]), 2)
        self.assertEqual(result["cells"][1]["value"], "0.123456789123456789")
        last = self.engine.rreo(version, limit=2, offset=2)
        self.assertIsNone(last["cells"][0]["value"])
        self.assertNotIn("amounts_brl", result)
        self.assertEqual(self.engine.rreo(version, account="missing")["row_count"], 0)
        with self.assertRaises(ValueError):
            self.engine.siop(version)
        with self.assertRaises(ValueError):
            self.engine.rreo(version, limit=501)

    def test_historic_null_autograph(self):
        data = parquet_rows([{"valor_autografo":None}], year=2009)
        version = stage_siop(self.catalog, 2009, fetch=siop_fetch(data, year=2009))
        self.assertIsNone(self.engine.siop(version)["amounts_brl"]["congress_approved"])


class ByteTTLCacheTests(unittest.TestCase):
    def test_byte_limit_lru_and_expiration(self):
        now = [0.0]
        cache = ByteTTLCache(max_bytes=5, max_entries=4, ttl_seconds=5, clock=lambda:now[0])
        cache.get_or_load("a", lambda: b"aaa")
        cache.get_or_load("b", lambda: b"bb")
        cache.get_or_load("a", lambda: self.fail("cache miss"))
        cache.get_or_load("c", lambda: b"cc")
        self.assertEqual(cache.stats()["bytes"], 5)
        self.assertEqual(cache.stats()["evictions"], 1)
        cache.get_or_load("oversize", lambda: b"longer")
        self.assertLessEqual(cache.stats()["bytes"], 5)
        now[0] = 5
        self.assertEqual(cache.get_or_load("a", lambda:b"new"), b"new")

    def test_single_flight_threaded_and_error_not_cached(self):
        cache = ByteTTLCache(max_bytes=100, max_entries=5, ttl_seconds=5)
        started, release = Event(), Event()
        count = [0]
        lock = Lock()
        def compute():
            with lock: count[0] += 1
            started.set()
            if not release.wait(2): raise RuntimeError("test timeout")
            return b"same"
        with ThreadPoolExecutor(max_workers=5) as pool:
            futures = [pool.submit(cache.get_or_load, "key", compute) for _ in range(5)]
            self.assertTrue(started.wait(2))
            sleep(0.05)
            release.set()
            self.assertEqual([f.result(2) for f in futures], [b"same"]*5)
        self.assertEqual(count[0], 1)
        def fail():
            raise ValueError("failure")
        with self.assertRaises(ValueError):
            cache.get_or_load("bad", fail)
        self.assertEqual(cache.get_or_load("bad", lambda:b"success"), b"success")

    def test_inflight_bound_and_oversize_result_not_retained(self):
        cache = ByteTTLCache(max_bytes=2, max_entries=2, ttl_seconds=5, max_inflight=1)
        started, release = Event(), Event()
        def blocking():
            started.set()
            if not release.wait(2): raise RuntimeError("test timeout")
            return b"abc"
        with ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(cache.get_or_load, "active", blocking)
            self.assertTrue(started.wait(2))
            with self.assertRaises(CacheBusy):
                cache.get_or_load("different", lambda:b"b")
            release.set()
            self.assertEqual(future.result(2), b"abc")
        self.assertEqual(cache.stats()["bytes"], 0)
        self.assertEqual(cache.stats()["oversize"], 1)
        self.assertEqual(cache.get_or_load("active", lambda:b"ok"), b"ok")


class SecurityAndEvidenceTests(unittest.TestCase):
    def test_duckdb_external_file_not_allowlisted_cannot_be_read(self):
        import duckdb
        with tempfile.TemporaryDirectory() as tmp:
            catalog = Catalog(Path(tmp) / "catalog")
            data = parquet_rows([{}])
            first = stage_siop(catalog, 2025, fetch=siop_fetch(data))
            forbidden = Path(tmp) / "not-allowed.parquet"
            forbidden.write_bytes(data)
            engine = AnalyticsEngine(catalog)
            with engine._connection(catalog.load(first).path) as connection:
                with self.assertRaises(duckdb.Error):
                    connection.execute("SELECT * FROM read_parquet(?)", [str(forbidden)]).fetchall()

    def test_rreo_original_pages_retained_and_verified(self):
        with tempfile.TemporaryDirectory() as tmp:
            catalog = Catalog(Path(tmp))
            raw = page([report_item()])
            version = stage_rreo(catalog, 2025, "PR", 6, fetch=lambda *_: raw)
            loaded = catalog.load(version, verify=True)
            evidence = Path(tmp) / version / loaded.manifest["captures"][0]["filename"]
            self.assertEqual(evidence.read_bytes(), raw)
            evidence.write_bytes(b"x" * len(raw))
            with self.assertRaises(CatalogError):
                catalog.load(version, verify=True)
