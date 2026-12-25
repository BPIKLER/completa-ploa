import unittest

from fastapi.testclient import TestClient
from ploa.adapters.http import app


class ApiTests(unittest.TestCase):
    def test_health(self):
        response = TestClient(app).get("/healthz")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_synthetic_overview_explicitly_labeled_and_versioned(self):
        response = TestClient(app).get("/api/v1/fixtures/overview")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["synthetic"])
        self.assertEqual(data["publication"]["id"], "synthetic-v1")
        self.assertEqual(data["amounts_brl"]["approved"], "300.30")
        self.assertIsNone(data["amounts_brl"]["liquidated"])
        self.assertEqual(response.headers["cache-control"], "no-store")

    def test_no_real_data_route_yet(self):
        self.assertEqual(TestClient(app).get("/api/v1/overview").status_code, 404)
