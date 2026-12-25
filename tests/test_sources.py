import hashlib
import io
import json
import unittest
from decimal import Decimal

import pyarrow as pa
import pyarrow.parquet as pq

from ploa.adapters.sources.common import SourceError
from ploa.adapters.sources.siop import CODES, STAGE_COLUMNS, read_siop
from ploa.adapters.sources.siconfi import RREO_ENDPOINT, read_rreo


def parquet_rows(rows, year=2025, bad_type=False):
    schema = pa.schema(
        [("exercicio", pa.int16()), ("funcao_descricao", pa.string())]
        + [(name, pa.string()) for name in CODES]
        + [(name, pa.string() if bad_type and name == "valor_pago" else pa.decimal128(18, 2))
           for name in STAGE_COLUMNS.values()]
    )
    data = []
    for row in rows:
        obj = {name: "01" for name in CODES}
        obj.update(exercicio=year, funcao_descricao="Função de teste",
                   elemento_despesa_codigo="00", **{col: Decimal("0") for col in STAGE_COLUMNS.values()})
        obj.update(row)
        data.append(obj)
    out = io.BytesIO()
    pq.write_table(pa.Table.from_pylist(data, schema=schema), out)
    return out.getvalue()


def siop_fetch(data, year=2025, digest=None):
    def fetch(url, max_bytes):
        if url.endswith(".sha256"):
            checksum = digest or hashlib.sha256(data).hexdigest()
            return f"{checksum}  loa{year}.parquet\n".encode()
        return data
    return fetch


def report_item(**changes):
    item = dict(exercicio=2025, periodo=6, periodicidade="Bimestral", demonstrativo="RREO",
                instituicao="Estado de teste", cod_ibge=41, uf="PR", anexo="RREO-Anexo 01",
                rotulo="Receitas", coluna="Previsão Inicial", cod_conta="TEST01",
                conta="Conta de teste", valor="0.10")
    item.update(changes)
    return item


def page(items, more=False, offset=0):
    return json.dumps(dict(items=items, hasMore=more, offset=offset, count=len(items))).encode()


class SiopContractTests(unittest.TestCase):
    def test_verified_parquet_preserves_stage_and_function_grain(self):
        data = parquet_rows([
            {"valor_dotacao_inicial": Decimal("100.10"), "valor_autografo": Decimal("105.20")},
            {"elemento_despesa_codigo": "14", "valor_pago": Decimal("25.30"),
             "valor_projeto_lei": Decimal("80.00"), "valor_empenhado": Decimal("70.00")},
            {"funcao_codigo": "02", "funcao_descricao": "Outra função", "valor_dotacao_inicial": Decimal("50.10")},
        ])
        snapshot = read_siop(2025, fetch=siop_fetch(data))
        self.assertEqual(snapshot["row_count"], 3)
        self.assertEqual(snapshot["amounts_brl"]["approved"], "150.20")
        self.assertEqual(snapshot["amounts_brl"]["congress_approved"], "105.20")
        self.assertEqual(snapshot["amounts_brl"]["paid"], "25.30")
        self.assertEqual(snapshot["functions"][0]["code"], "01")
        self.assertEqual(snapshot["functions"][0]["amounts_brl"]["proposed"], "80.00")
        self.assertEqual(snapshot["functions"][0]["amounts_brl"]["approved"], "100.10")
        self.assertEqual(snapshot["status"], "candidate")
        self.assertEqual(snapshot["captures"][1]["sha256"], hashlib.sha256(data).hexdigest())

    def test_bad_checksum_rejected(self):
        with self.assertRaises(SourceError):
            read_siop(2025, fetch=siop_fetch(b"not parquet", digest="a"*64))

    def test_duplicate_grain_rejected(self):
        data = parquet_rows([{}, {}])
        with self.assertRaises(SourceError):
            read_siop(2025, fetch=siop_fetch(data))

    def test_wrong_exercise_rejected(self):
        data = parquet_rows([{}], year=2024)
        with self.assertRaises(SourceError):
            read_siop(2025, fetch=siop_fetch(data))

    def test_invalid_money_type_rejected(self):
        data = parquet_rows([{"valor_pago": "0.0"}], bad_type=True)
        with self.assertRaises(SourceError):
            read_siop(2025, fetch=siop_fetch(data))

    def test_unexpected_missing_money_rejected(self):
        data = parquet_rows([{"valor_pago": None}])
        with self.assertRaises(SourceError):
            read_siop(2025, fetch=siop_fetch(data))

    def test_historical_autograph_missing_remains_null(self):
        data = parquet_rows([{"valor_autografo": None}], year=2009)
        result = read_siop(2009, fetch=siop_fetch(data, year=2009))
        self.assertIsNone(result["amounts_brl"]["congress_approved"])
        self.assertEqual(result["amounts_brl"]["paid"], "0.00")


class RreoContractTests(unittest.TestCase):
    def test_pagination_preserves_cells_no_sum(self):
        responses = iter([
            page([report_item()], more=True),
            page([report_item(coluna="Receitas Realizadas", valor="0.00")], offset=1),
        ])
        urls, delays = [], []
        def fetch(url, limit):
            urls.append(url)
            return next(responses)
        result = read_rreo(2025, "PR", 6, fetch=fetch, pause=delays.append)
        self.assertEqual(result["row_count"], 2)
        self.assertEqual(result["cells"][0]["value"], "0.10")
        self.assertEqual(result["cells"][1]["value"], "0.00")
        self.assertNotIn("amounts_brl", result)
        self.assertEqual(len(result["captures"]), 2)
        self.assertTrue(all(url.startswith(RREO_ENDPOINT + "?") for url in urls))
        self.assertIn("offset=1", urls[1])
        self.assertEqual(delays, [1.1])
        self.assertEqual(result["status"], "candidate")

    def test_wrong_entity_rejected(self):
        with self.assertRaises(SourceError):
            read_rreo(2025, "PR", 6, fetch=lambda *_: page([report_item(cod_ibge=35)]))

    def test_duplicate_cell_rejected(self):
        with self.assertRaises(SourceError):
            read_rreo(2025, "PR", 6, fetch=lambda *_: page([report_item(), report_item()]))

    def test_pagination_cannot_claim_partial_as_complete(self):
        with self.assertRaises(SourceError):
            read_rreo(2025, "PR", 6, max_pages=1, fetch=lambda *_: page([report_item()], more=True))

    def test_empty_page_with_more_rejected(self):
        with self.assertRaises(SourceError):
            read_rreo(2025, "PR", 6, fetch=lambda *_: page([], more=True))

    def test_null_and_decimal_literal(self):
        response = b'{"items":[' + json.dumps(report_item(valor=None)).encode() + b',' + \
                   json.dumps(report_item(coluna="Outra", valor="MARKER")).replace('"MARKER"', '0.123456789123456789').encode() + b'],"hasMore":false}'
        result = read_rreo(2025, "PR", 6, fetch=lambda *_: response)
        self.assertIsNone(result["cells"][0]["value"])
        self.assertEqual(result["cells"][1]["value"], "0.123456789123456789")

    def test_invalid_state_prevents_network(self):
        with self.assertRaises(SourceError):
            read_rreo(2025, "MUNICIPIO", 6, fetch=lambda *_: self.fail("unexpected request"))
