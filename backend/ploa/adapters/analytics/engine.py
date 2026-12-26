"""Consultas parametrizadas, apenas sobre versões explícitas do catálogo."""
from contextlib import contextmanager
import json
import re
from threading import BoundedSemaphore

import duckdb

from ploa.adapters.analytics.catalog import Catalog, CatalogError
from ploa.adapters.analytics.result_cache import ByteTTLCache, CacheBusy
from ploa.adapters.sources.contracts import STAGE_COLUMNS
from ploa.domain.state_indicators import indicators, REVENUE_CODE, EXPENSE_CODE


def _encode(result):
    return json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode()


def _amounts(values):
    return {key: format(value, "f") if value is not None else None
            for key, value in zip(STAGE_COLUMNS, values)}


class AnalyticsEngine:
    def __init__(self, catalog: Catalog, *, cache=None, indicator_cache=None, memory_limit="128MiB", threads=1, concurrent_queries=1):
        if type(threads) is not int or not 1 <= threads <= 2 or type(concurrent_queries) is not int or not 1 <= concurrent_queries <= 2:
            raise ValueError("Orçamento de concorrência inválido")
        self.catalog = catalog
        self.cache = cache if cache is not None else ByteTTLCache()
        self.indicator_cache = indicator_cache if indicator_cache is not None else ByteTTLCache(
            max_bytes=512*1024,max_entries=128,ttl_seconds=300,max_inflight=4)
        self.memory_limit, self.threads = memory_limit, threads
        self._slots = BoundedSemaphore(concurrent_queries)

    @contextmanager
    def _connection(self, path):
        if not self._slots.acquire(timeout=10):
            raise CacheBusy("Motor analítico ocupado")
        try:
            config = {"threads": self.threads, "memory_limit": self.memory_limit, "max_temp_directory_size": "0B",
                      "autoload_known_extensions": False, "autoinstall_known_extensions": False}
            with duckdb.connect(database=":memory:", config=config) as connection:
                connection.execute("SET allowed_paths = ?", [[str(path)]])
                connection.execute("SET enable_external_access = false")
                connection.execute("SET lock_configuration = true")
                yield connection
        finally:
            self._slots.release()

    def _cached(self, version_id, source, operation, args, loader, prepare=None):
        version = self.catalog.load(version_id)
        if version.manifest["source"] != source:
            raise ValueError("Operação incompatível com a fonte")
        key = ("analytics-v1", version_id, version.fingerprint, operation, *args)
        def compute():
            verified = self.catalog.load(version_id, verify=True)
            if verified.fingerprint != version.fingerprint:
                raise CatalogError("Versão mudou durante verificação")
            prepared=prepare(verified) if prepare is not None else None
            with self._connection(verified.path) as connection:
                result = loader(connection, verified, prepared) if prepare is not None else loader(connection, verified)
            if self.catalog.load(version_id).fingerprint != verified.fingerprint:
                raise CatalogError("Versão mudou durante consulta")
            return _encode(result)
        return json.loads(self.cache.get_or_load(key, compute))

    def siop(self, version_id, *, function=None):
        if function is not None and (not isinstance(function, str) or not re.fullmatch(r"[0-9]{2}", function)):
            raise ValueError("Código de função deve ter dois dígitos")
        def query(con, version):
            columns = ", ".join(f"CASE WHEN count({col}) = count(*) THEN sum({col}) ELSE NULL END"
                                for col in STAGE_COLUMNS.values())
            rows = con.execute(f"""
                SELECT grouping(funcao_codigo) AS is_total, funcao_codigo,
                       max(funcao_descricao), count(*), {columns}
                FROM read_parquet(?)
                WHERE (? IS NULL OR funcao_codigo = ?)
                GROUP BY GROUPING SETS ((), (funcao_codigo))
                ORDER BY is_total DESC, funcao_codigo
            """, [str(version.path), function, function]).fetchall()
            total, *details = rows
            amounts = _amounts(total[4:])
            if function is None and (total[3] != version.manifest["row_count"] or amounts != version.manifest["amounts_brl"]):
                raise CatalogError("Agregação DuckDB não concilia com a validação de origem")
            return {"status": "candidate", "version": version_id, "publication": version.manifest["publication"],
                    "scope": "OFSS", "row_count": total[3], "amounts_brl": amounts,
                    "functions": [{"code": row[1], "label": row[2] or "", "row_count": row[3],
                                   "amounts_brl": _amounts(row[4:])} for row in details]}
        return self._cached(version_id, "SIOP", "overview", (function,), query)

    def _query_indicators(self, verified):
        names=("anexo","rotulo","coluna","cod_conta","conta","value")
        with self._connection(verified.path) as con:
            rows=con.execute("""SELECT anexo, rotulo, coluna, cod_conta, conta, value
                FROM read_parquet(?) WHERE cod_conta IN (?, ?)""",
                [str(verified.path),REVENUE_CODE,EXPENSE_CODE]).fetchall()
        return indicators(verified.manifest["publication"]["fiscal_year"],(dict(zip(names,row)) for row in rows))

    def _state_summary(self, loaded, *, verified=False):
        if loaded.manifest["source"]!="SICONFI" or loaded.manifest.get("annex")!="RREO-Anexo 01":
            raise ValueError("Operação incompatível com a fonte")
        version_id=loaded.manifest["version"]
        key=("rreo-indicators-v1",version_id,loaded.fingerprint)
        def load():
            checked=loaded if verified else self.catalog.load(version_id,verify=True)
            if checked.fingerprint!=loaded.fingerprint:
                raise CatalogError("Versão mudou durante verificação")
            projection=checked.manifest.get("indicator_projection")
            result=self._query_indicators(checked) if projection is None else projection
            if self.catalog.load(version_id).fingerprint!=checked.fingerprint:
                raise CatalogError("Versão mudou durante consulta")
            return _encode(result)
        return json.loads(self.indicator_cache.get_or_load(key,load))

    def state_summary(self, version_id):
        return self._state_summary(self.catalog.load(version_id))

    def state_nature(self, version_id):
        from ploa.domain.state_nature import nature, GROUPS
        def query(con, version):
            if version.manifest.get("annex") != "RREO-Anexo 01":
                raise ValueError("Consulta exige RREO Anexo 01")
            names=("anexo","rotulo","coluna","cod_conta","conta","value")
            codes=[x[0] for x in GROUPS.values()]
            rows=con.execute("SELECT anexo,rotulo,coluna,cod_conta,conta,value FROM read_parquet(?) WHERE cod_conta IN ("+",".join("?" for _ in codes)+")",
                             [str(version.path),*codes]).fetchall()
            return {"status":"candidate","version":version_id,"publication":version.manifest["publication"],
                    "scope":"report_cells_not_additive","row_count":len(rows),
                    **nature(version.manifest["publication"]["fiscal_year"],[dict(zip(names,row)) for row in rows])}
        return self._cached(version_id,"SICONFI","state-nature-v1",(),query)

    def state_functions(self, version_id):
        from ploa.domain.state_functions import functions, ANNEX
        def query(con, version):
            if version.manifest.get("annex") != ANNEX:
                raise ValueError("Consulta exige RREO Anexo 02")
            names=("anexo","rotulo","coluna","cod_conta","conta","value")
            rows=con.execute("SELECT anexo,rotulo,coluna,cod_conta,conta,value FROM read_parquet(?) ORDER BY ordinal",
                             [str(version.path)]).fetchall()
            if len(rows)!=version.manifest["row_count"]:
                raise CatalogError("Células não conciliam com manifesto")
            return {"status":"candidate","version":version_id,"publication":version.manifest["publication"],
                    "scope":"report_cells_not_additive","row_count":len(rows),
                    **functions(version.manifest["publication"]["fiscal_year"],[dict(zip(names,row)) for row in rows])}
        return self._cached(version_id,"SICONFI","state-functions-v1",(),query)

    def rreo(self, version_id, *, account=None, limit=50, offset=0):
        if account is not None and (not isinstance(account, str) or not 1 <= len(account) <= 128):
            raise ValueError("Código de conta inválido")
        if type(limit) is not int or not 1 <= limit <= 200 or type(offset) is not int or not 0 <= offset <= 100000:
            raise ValueError("Limites de paginação inválidos")
        def query(con, version, summary):
            path = str(version.path)
            filters = [path, account, account]
            count = con.execute("SELECT count(*) FROM read_parquet(?) WHERE (? IS NULL OR cod_conta = ?)", filters).fetchone()[0]
            rows = con.execute("""
                SELECT anexo, rotulo, coluna, cod_conta, conta, value
                FROM read_parquet(?) WHERE (? IS NULL OR cod_conta = ?)
                ORDER BY ordinal LIMIT ? OFFSET ?
            """, [*filters, limit, offset]).fetchall()
            if account is None and count != version.manifest["row_count"]:
                raise CatalogError("Número de células não concilia com o manifesto")
            names = ("anexo", "rotulo", "coluna", "cod_conta", "conta", "value")
            return {"status": "candidate", "version": version_id, "publication": version.manifest["publication"],
                    "indicators": summary, "scope": "report_cells_not_additive", "row_count": count, "limit": limit, "offset": offset,
                    "cells": [dict(zip(names, row)) for row in rows]}
        return self._cached(version_id, "SICONFI", "cells-indicators-v2", (account, limit, offset), query,
                            prepare=lambda loaded:self._state_summary(loaded,verified=True))
