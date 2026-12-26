"""O servidor de navegador não pode ser usado com um catálogo oficial."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from ploa.adapters.analytics.catalog import Catalog, stage_rreo
from ploa.adapters.analytics.publications import PublicationRegistry
from ploa.web_fixture_server import create_web_fixture_app, app_factory
from test_sources import page, report_item


class WebFixtureServerTests(unittest.TestCase):
    def test_rejects_without_explicit_mode_and_empty_catalog(self):
        with patch.dict("os.environ",{},clear=True):
            with self.assertRaises(ValueError):
                app_factory()
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                create_web_fixture_app(tmp)

    def test_synthetic_only_server_can_exercise_many_browser_journeys(self):
        with tempfile.TemporaryDirectory() as tmp:
            catalog=Catalog(Path(tmp))
            version=stage_rreo(catalog,2025,"PR",6,fetch=lambda *_:page([report_item()]))
            registry=PublicationRegistry(catalog)
            registry.approve(version,reviewer="CI",review_reference="fixture:test",reason="test",allow_synthetic=True)
            registry.activate(version,allow_synthetic=True)
            with TestClient(create_web_fixture_app(tmp)) as client:
                for _ in range(65):
                    response=client.get("/api/v1/status")
                    self.assertEqual(response.status_code,200)
                    self.assertEqual(response.headers["cache-control"],"no-store")
                cells=client.get("/api/v1/states/PR/2025/rreo/6/cells").json()
                self.assertIs(cells["synthetic"],True)
            # Um manifesto não sintético não pode abrir o servidor privilegiado de teste.
            from unittest.mock import patch
            loaded=catalog.load(version)
            with patch.object(Catalog,"load",return_value=type(loaded)({**loaded.manifest,"data_kind":"source"},loaded.path,loaded.fingerprint)):
                with self.assertRaises(ValueError):
                    create_web_fixture_app(tmp)
