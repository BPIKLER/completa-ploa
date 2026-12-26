"""Benchmark repetível: sintético no PR, amostra oficial somente na CI de fontes."""
import argparse
from decimal import Decimal
from hashlib import sha256
import json
import math
from pathlib import Path
import resource
from statistics import median
import tempfile
from time import perf_counter

import pyarrow as pa
import pyarrow.parquet as pq

from ploa.adapters.analytics.catalog import Catalog, stage_siop, stage_rreo
from ploa.adapters.analytics.engine import AnalyticsEngine
from ploa.adapters.sources.siop import CODES, STAGE_COLUMNS


def synthetic_fetch(rows, year=2025):
    """Uma partição anual artificial com códigos de função e grão disjunto."""
    data = {"exercicio": pa.array([year] * rows, type=pa.int16()),
            "funcao_descricao": pa.array([f"Função TESTE {i % 29 + 1:02}" for i in range(rows)])}
    for code in CODES:
        if code == "funcao_codigo":
            data[code] = pa.array([f"{i % 29 + 1:02}" for i in range(rows)])
        elif code == "subtitulo_codigo":
            data[code] = pa.array([f"T{i:06}" for i in range(rows)])
        else:
            data[code] = pa.array(["01"] * rows)
    for column in STAGE_COLUMNS.values():
        data[column] = pa.array([Decimal("100.10")] * rows, type=pa.decimal128(18, 2))
    output = pa.BufferOutputStream()
    pq.write_table(pa.table(data), output, compression="zstd")
    parquet = output.getvalue().to_pybytes()
    digest = sha256(parquet).hexdigest()
    return lambda url, limit: f"{digest}  loa{year}.parquet\n".encode() if url.endswith(".sha256") else parquet


def duration_ms(call):
    start = perf_counter()
    result = call()
    return result, (perf_counter() - start) * 1000


def stats(samples):
    ordered = sorted(samples)
    return {"n": len(ordered), "p50_ms": round(median(ordered), 3),
            "p95_ms": round(ordered[math.ceil(0.95 * len(ordered)) - 1], 3)}


def run(source, rows):
    with tempfile.TemporaryDirectory(prefix="ploa-benchmark-") as tmp:
        catalog = Catalog(Path(tmp))
        start = perf_counter()
        if source == "synthetic":
            version = stage_siop(catalog, 2025, fetch=synthetic_fetch(rows))
        elif source == "siop":
            version = stage_siop(catalog, 2025)
        else:
            version = stage_rreo(catalog, 2025, "PR", 6)
        stage_ms = (perf_counter() - start) * 1000
        version_data = catalog.load(version, verify=True)
        manifest = version_data.manifest
        def query(engine):
            return engine.rreo(version) if source == "rreo" else engine.siop(version)
        # Novo cache de resultado para cada cold sample; cache de arquivos do SO permanece.
        cold = []
        for _ in range(8):
            result, ms = duration_ms(lambda: query(AnalyticsEngine(catalog)))
            cold.append(ms)
            assert result["row_count"] == manifest["row_count"]
            if source != "rreo":
                assert result["amounts_brl"] == manifest["amounts_brl"]
        engine = AnalyticsEngine(catalog)
        baseline = query(engine)
        warm = []
        for _ in range(40):
            result, ms = duration_ms(lambda: query(engine))
            assert result == baseline
            warm.append(ms)
        cache = engine.cache.stats()
        assert cache["hits"] == 40 and cache["misses"] == 1
        if source == "synthetic":
            assert result["row_count"] == rows and Decimal(result["amounts_brl"]["paid"]) == Decimal("100.10") * rows
        summary = {"kind": source, "status": "candidate", "version": version,
                   "row_count": manifest["row_count"], "catalog_bytes": catalog.usage_bytes(),
                   "analytical_bytes": manifest["analytical"]["bytes"],
                   "files": manifest["files"], "capture_receipts": manifest["captures"],
                   "stage_ms": round(stage_ms, 3), "cold_result_cache": stats(cold), "warm_result_cache": stats(warm),
                   "cache": cache, "duckdb_threads": 1, "duckdb_buffer_limit": "128 MiB",
                   "peak_rss_mib_linux": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 2)}
        if source != "rreo":
            summary["amounts_brl"] = result["amounts_brl"]
        print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", choices=("synthetic", "siop", "rreo"), default="synthetic")
    parser.add_argument("--rows", type=int, default=80000)
    args = parser.parse_args()
    if not 1 <= args.rows <= 200000:
        parser.error("--rows fora do limite")
    run(args.source, args.rows)
