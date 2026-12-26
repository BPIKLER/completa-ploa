import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from ploa.adapters.analytics.catalog import Catalog
from ploa.adapters.analytics.publications import PublicationRegistry
from ploa.adapters.sources.siconfi import STATES
from ploa.state_inventory import inventory
from test_sources import page, report_item


class StateInventoryTests(unittest.TestCase):
    def test_inventory_separates_uf_missing_invalid_and_candidate(self):
        requests, pauses = [], []
        by_code = {str(code):uf for uf,code in STATES.items()}
        def fetch(url, limit):
            params=parse_qs(urlsplit(url).query)
            uf=by_code[params["id_ente"][0]]
            requests.append(uf)
            if uf == "SP":
                return page([])
            if uf == "SC":
                return page([report_item(uf="PR")])
            return page([report_item(uf=uf,cod_ibge=STATES[uf],valor="0.10"),
                         report_item(uf=uf,cod_ibge=STATES[uf],coluna="Outra",valor=None)])
        with tempfile.TemporaryDirectory() as tmp:
            catalog=Catalog(Path(tmp))
            result=inventory(catalog,2025,6,fetch=fetch,pause=pauses.append,emit=lambda *_:None)
            self.assertEqual(set(requests),set(STATES))
            self.assertEqual(len(requests),27)
            self.assertEqual(pauses,[1.1]*26)
            self.assertEqual(result["summary"]["candidate"],25)
            self.assertEqual(result["summary"]["no_cells"],1)
            self.assertEqual(result["summary"]["failed"],1)
            self.assertEqual(result["summary"]["total_cells"],50)
            self.assertEqual(result["summary"]["available_indicators"],0)
            self.assertEqual(set(result["states"][0]["indicator_status"].values()),{"missing"})
            self.assertEqual(len(catalog.versions()),25)
            self.assertEqual(PublicationRegistry(catalog).status(allow_synthetic=True)["active_publications"],0)
            entries={item["uf"]:item for item in result["states"]}
            self.assertEqual(entries["SP"]["status"],"no_cells")
            self.assertEqual(len(entries["SP"]["captures"]),1)
            self.assertEqual(len(entries["SP"]["captures"][0]["sha256"]),64)
            self.assertEqual(entries["SC"]["status"],"failed")
            self.assertEqual(entries["PR"]["status"],"candidate")
            self.assertEqual(entries["PR"]["verified_cells"],2)
            self.assertEqual(entries["PR"]["data_kind"],"synthetic")
            self.assertGreater(entries["PR"]["catalog_bytes"],0)
