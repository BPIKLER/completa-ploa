from dataclasses import replace
import unittest
from fractions import Fraction

from ploa.load_model import monthly_scenario, scenarios
from ploa.loadtest import (RequestSpec, Sample, report_samples, make_probes, make_workload,
                           validate_target, latency_percentiles, resource_delta, validate_payload, transport_category)


def example_index():
    return {
        "synthetic":True,
        "federal":{str(y):{"version":f"siop-{y}-synthetic","rows":80000} for y in (2022,2023,2024,2025)},
        "historical":{"year":2025,"version":"siop-old-synthetic","rows":40000},
        "states":[{"uf":uf,"year":2025,"period":period,"version":f"rreo-{uf}-{period}-synthetic","rows":690}
                  for uf in ("PR","SP","AC","DF") for period in (5,6)],
        "publications":13,
    }


class LoadModelTests(unittest.TestCase):
    def test_monthly_arithmetic_without_rounding_down_the_peak(self):
        models=scenarios()
        self.assertEqual([m["origin_target_rps"] for m in models],[4,20,39])
        self.assertEqual([m["monthly_api_requests"] for m in models],[500000,2500000,5000000])
        self.assertEqual(monthly_scenario(1000000,edge_hit=Fraction(4,5))["origin_target_rps"],8)
        self.assertEqual(monthly_scenario(1000000,requests_per_visit=10,peak_factor=50)["origin_target_rps"],193)

    def test_invalid_model_parameters_fail(self):
        for kw in ({"visits":0},{"days":0},{"peak_factor":0},{"requests_per_visit":0},{"edge_hit":Fraction(6,5)}):
            with self.subTest(kw=kw),self.assertRaises(ValueError):
                monthly_scenario(**({"visits":100000}|kw))

    def test_percentiles_use_nearest_rank_and_exclude_failures_in_success_latency(self):
        self.assertEqual(latency_percentiles([1,2,3,4,5])["p95_ms"],5)
        self.assertIsNone(latency_percentiles([])["p95_ms"])
        samples=[Sample("federal",200,10,12,100,0),Sample("federal",429,2,3,20,0),
                 Sample("state",503,5,7,20,0),Sample("catalog","client_drop",None,None,0,0)]
        r=report_samples(samples,offered_seconds=1,wall_seconds=2,target_rate=4)
        self.assertEqual(r["status_counts"],{"200":1,"429":1,"503":1,"client_drop":1})
        self.assertEqual(r["success_pct"],25)
        self.assertEqual(r["success_e2e_latency"]["p95_ms"],12)
        self.assertEqual(r["achieved_success_rps"],0.5)
        self.assertEqual(r["response_body_bytes"],140)

    def test_target_allowlist_blocks_external_and_userinfo(self):
        self.assertEqual(validate_target("http://ploa-load-api:8080"),("ploa-load-api",8080))
        self.assertEqual(validate_target("http://127.0.0.1:18083"),("127.0.0.1",18083))
        for v in ("http://example.com","https://ploa-load-api:8080","http://127.0.0.1.evil:8080","http://u@127.0.0.1:8080",
                  "http://ploa-load-api:8080/path","http://127.0.0.1:8080?x=y"):
            with self.subTest(v=v),self.assertRaises(ValueError):validate_target(v)

    def test_traffic_reproducible_and_probes_unique(self):
        index=example_index()
        requests=make_workload(index,100,seed=42)
        self.assertEqual(requests,make_workload(index,100,seed=42))
        self.assertEqual(len(requests),100)
        self.assertTrue(all(r.path.startswith("/api/v1/") for r in requests))
        self.assertTrue({"federal","state","catalog","coverage","comparison","history","provenance"} <= {r.kind for r in requests})
        self.assertEqual(len({r.path for r in make_probes(index)}),24)

    def test_synthetic_response_contract_and_rate_limit_headers(self):
        req=RequestSpec("/api/v1/federal/2025/overview","federal","v",10,"1001.00")
        body={"synthetic":True,"version":"v","row_count":10,"amounts_brl":{"paid":"1001.00"}}
        self.assertTrue(validate_payload(req,200,{"cache-control":"no-store"},body))
        self.assertFalse(validate_payload(req,200,{"cache-control":"no-store"},{**body,"synthetic":False}))
        self.assertFalse(validate_payload(req,200,{"cache-control":"public"},body))
        self.assertTrue(validate_payload(req,429,{"cache-control":"no-store","retry-after":"1"},{}))
        self.assertFalse(validate_payload(req,429,{"cache-control":"no-store"},{}))

    def test_load_coverage_contract_and_transport_classification(self):
        from http.client import RemoteDisconnected, IncompleteRead
        from json import JSONDecodeError
        from ploa.adapters.sources.siconfi import STATES
        request=next(r for r in make_workload(example_index(),100,seed=42) if r.kind=="coverage")
        expected=dict(request.coverage)
        items=[dict(uf=uf,status="available" if uf in expected else "unavailable",
                    version=expected.get(uf),synthetic=True if uf in expected else None,
                    row_count=690 if uf in expected else None,published_at="2025-01-01" if uf in expected else None) for uf in STATES]
        _,_,_,_,year,_,period,_=request.path.split("/")
        body={"states":items,"available_count":len(expected),"year":int(year),"period":int(period),"annex":"RREO-Anexo 01"}
        self.assertTrue(validate_payload(request,200,{"cache-control":"no-store"},body))
        self.assertFalse(validate_payload(request,200,{"cache-control":"no-store"},{**body,"states":items[:-1]}))
        self.assertEqual(transport_category(RemoteDisconnected()),"remote_disconnected")
        self.assertEqual(transport_category(IncompleteRead(b"",1)),"incomplete_read")
        self.assertEqual(transport_category(TimeoutError()),"timeout")
        self.assertEqual(transport_category(ConnectionResetError()),"connection")
        self.assertEqual(transport_category(JSONDecodeError("x","",0)),"decode")
        report=report_samples([Sample("state","transport_error",1,1,0,0,"timeout")],
                             offered_seconds=1,wall_seconds=1,target_rate=1)
        self.assertEqual(report["transport_errors"],{"timeout":1})
        self.assertEqual(report["success"],0)

    def test_resource_delta_cpu_ram_io_and_oom(self):
        a={"at":1.0,"cpu_usage_usec":1000000,"memory_current":10,"memory_peak":15,"io_read_bytes":5,"io_write_bytes":2,"oom_kill":0,"cpu_throttled_usec":0,"nr_throttled":0}
        b={**a,"at":2.0,"cpu_usage_usec":1500000,"memory_current":20,"memory_peak":25,"io_read_bytes":15,"io_write_bytes":8,"nr_throttled":2,"cpu_throttled_usec":50000}
        r=resource_delta([a,b])
        self.assertEqual(r["average_vcpu"],0.5)
        self.assertEqual(r["peak_sampled_memory_bytes"],20)
        self.assertEqual(r["cgroup_peak_bytes_cumulative"],25)
        self.assertEqual(r["read_bytes"],10)
        self.assertEqual(r["write_bytes"],6)
        self.assertEqual(r["oom_kills"],0)
        self.assertEqual(r["throttled_periods"],2)
        self.assertIsNone(resource_delta([a,{**b,"io_write_bytes":None}])["write_bytes"])


if __name__=="__main__":
    unittest.main()
