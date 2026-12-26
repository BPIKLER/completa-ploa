import json
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from ploa.adapters.analytics.catalog import Catalog
from ploa.adapters.http import create_app
from ploa.load_fixture import prepare, MARKER_NAME, synthetic_rreo
from ploa.loadtest_server import create_benchmark_app,cgroup_metrics
from ploa.loadtest import make_workload,validate_payload


class FixtureTests(unittest.TestCase):
    def test_rreo_fixture_scope_and_unique_cells(self):
        items=json.loads(synthetic_rreo("PR",2025,6))["items"]
        self.assertEqual(len(items),698)
        self.assertEqual(len({(x["cod_conta"],x["coluna"]) for x in items}),698)
        self.assertEqual(len({x["cod_conta"] for x in items}),117)
        self.assertEqual({(x["uf"],x["periodo"],x["cod_ibge"]) for x in items},{("PR",6,41)})

    def test_catalog_and_benchmark_entrypoint_are_synthetic_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/"catalog"
            idx=prepare(root,federal_rows=58,historical_rows=29,years=(2024,2025),states=("PR",),periods=(6,))
            self.assertEqual(idx["publications"],4)
            self.assertEqual(idx["federal_rows"],145)
            self.assertEqual(idx["state_cells"],698)
            self.assertTrue(all(Catalog(root).load(v).manifest["data_kind"]=="synthetic" for v in Catalog(root).versions()))
            with self.assertRaises(ValueError):prepare(root)
            with TestClient(create_app(catalog_root=root)) as production:
                self.assertEqual(production.get("/__benchmark__/metrics").status_code,404)
                self.assertEqual(production.get("/api/v1/federal/2025/overview").status_code,404)
            with TestClient(create_benchmark_app(root,"extended")) as test:
                metrics=test.get("/__benchmark__/metrics").json()
                self.assertEqual(metrics["global_rate"],60)
                self.assertEqual(metrics["cache"]["entries"],0)
                self.assertEqual(test.get("/api/v1/federal/2024/overview").json()["row_count"],58)
                self.assertEqual(test.get("/__benchmark__/metrics").json()["cache"]["misses"],1)
                requests={spec.kind:spec for spec in make_workload(idx,200,123) if spec.kind in ("comparison","history")}
                self.assertEqual(set(requests),{"comparison","history"})
                for spec in requests.values():
                    response=test.get(spec.path)
                    self.assertTrue(validate_payload(spec,response.status_code,response.headers,response.json()),response.text)
                    wrong={**response.json(),"methodology":"incorrect"}
                    self.assertFalse(validate_payload(spec,response.status_code,response.headers,wrong))

            (root/MARKER_NAME).unlink()
            with self.assertRaises(ValueError):create_benchmark_app(root,"default")

    def test_resource_cgroup_metrics_allow_missing_io(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for name,value in (("cpu.max","50000 100000"),("cpu.stat","usage_usec 200\nnr_throttled 3\nthrottled_usec 5"),
                               ("memory.current","500"),("memory.max","402653184"),("memory.events","oom 0\noom_kill 0")):
                (root/name).write_text(value)
            r=cgroup_metrics(root)
            self.assertEqual(r["memory_current"],500)
            self.assertEqual(r["memory_max"],402653184)
            self.assertEqual(r["cpu_usage_usec"],200)
            self.assertIsNone(r["io_read_bytes"])
            (root/"io.stat").write_text("8:0 rbytes=10 wbytes=20 rios=1 wios=2\n8:1 rbytes=15 wbytes=30 rios=2 wios=3")
            r=cgroup_metrics(root)
            self.assertEqual(r["io_read_bytes"],25)
            self.assertEqual(r["io_write_bytes"],50)


if __name__=="__main__":
    unittest.main()
