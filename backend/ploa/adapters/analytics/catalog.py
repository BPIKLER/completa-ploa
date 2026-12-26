"""Catálogo local imutável de candidatos; originais retidos, sem apagar evidências."""
from contextlib import contextmanager
from dataclasses import dataclass
import fcntl
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

from ploa.adapters.sources.common import Fetch, get_bytes

ID_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,160}")
FILE_PATTERN = re.compile(r"(?:official\.parquet|report\.parquet|legal\.parquet|evidence-\d{3}\.bin)")
HASH_PATTERN = re.compile(r"[a-f0-9]{64}")


class CatalogError(ValueError):
    """Falha de orçamento de disco, versão ou integridade."""


@dataclass(frozen=True)
class Version:
    manifest: dict
    path: Path
    fingerprint: str


def _file_hash(path):
    digest = sha256()
    with path.open("rb") as stream:
        while block := stream.read(1024 * 1024):
            digest.update(block)
    return digest.hexdigest()


def _json_bytes(value):
    return (json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


def _fsync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _file_info(name, data):
    return dict(name=name, bytes=len(data), sha256=sha256(data).hexdigest())


class Catalog:
    def __init__(self, root: Path, max_bytes=512 * 1024 * 1024, *, create=True):
        if type(max_bytes) is not int or max_bytes < 1:
            raise CatalogError("Orçamento de disco inválido")
        self.root = Path(root).resolve()
        if create:
            self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        elif not self.root.is_dir():
            raise CatalogError("Catálogo não configurado ou inacessível")
        self.max_bytes = max_bytes

    @contextmanager
    def _locked(self):
        # Linux/Ubuntu e produção Linux; proteção entre processos cooperativos.
        with (self.root / ".catalog.lock").open("a+b") as lock:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)

    def usage_bytes(self):
        return sum(path.stat().st_size for path in self.root.rglob("*")
                   if path.is_file() and not path.is_symlink())

    def versions(self):
        return sorted(path.name for path in self.root.iterdir()
                      if path.is_dir() and not path.is_symlink()
                      and ID_PATTERN.fullmatch(path.name) and (path / "manifest.json").is_file())

    def load(self, version: str, *, verify=False) -> Version:
        if not isinstance(version, str) or not ID_PATTERN.fullmatch(version):
            raise CatalogError("Identificador de versão inválido")
        directory = self.root / version
        manifest_path = directory / "manifest.json"
        if directory.is_symlink() or manifest_path.is_symlink():
            raise CatalogError("Links simbólicos não são permitidos no catálogo")
        try:
            with manifest_path.open("rb") as stream:
                raw = stream.read(1024 * 1024 + 1)
            if len(raw) > 1024 * 1024:
                raise CatalogError("Manifesto excede o limite")
            m = json.loads(raw)
            schema = m["schema_version"]
            kind = m.get("data_kind")
            expected = m["publication"]["id"] + ("-a1" if schema == 1 else f"-a2-{kind}")
            if (m["version"] != version or schema not in (1, 2) or (schema == 2 and kind not in ("source", "synthetic"))
                    or m["status"] != "candidate" or m["source"] not in {"SIOP","SICONFI","STATE_LEGAL"} or expected != version
                    or not isinstance(m["files"], list) or not 1 <= len(m["files"]) <= 22):
                raise CatalogError("Manifesto incompatível")
            names = set()
            fingerprint = sha256(raw)
            file_records = {}
            for record in m["files"]:
                name = record["name"]
                if not FILE_PATTERN.fullmatch(name) or name in names or not HASH_PATTERN.fullmatch(record["sha256"]):
                    raise CatalogError("Arquivo inválido no manifesto")
                names.add(name)
                file_records[name] = record
                path = directory / name
                if path.is_symlink() or not path.is_file():
                    raise CatalogError("Evidência ou partição ausente")
                st = path.stat()
                if st.st_size != record["bytes"]:
                    raise CatalogError("Tamanho não confere com manifesto")
                fingerprint.update(str((st.st_size, st.st_mtime_ns, st.st_ctime_ns)).encode())
                if verify and _file_hash(path) != record["sha256"]:
                    raise CatalogError("SHA-256 da evidência ou partição divergente")
            analytical = m["analytical"]
            if analytical != file_records.get(analytical["name"]):
                raise CatalogError("Partição analítica não corresponde ao manifesto")
            if analytical["name"] != {"SIOP":"official.parquet","SICONFI":"report.parquet","STATE_LEGAL":"legal.parquet"}[m["source"]]:
                raise CatalogError("Partição analítica inválida para esta fonte")
            for receipt in m["captures"]:
                record = file_records.get(receipt["filename"])
                if not record or receipt["sha256"] != record["sha256"] or receipt["bytes"] != record["bytes"]:
                    raise CatalogError("Proveniência não corresponde a evidência")
            return Version(m, directory / analytical["name"], fingerprint.hexdigest())
        except CatalogError:
            raise
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            raise CatalogError("Versão ou manifesto ausente/inválido") from error

    def _stage(self, candidate, recorded, derived=None, *, data_kind):
        if candidate.get("status") != "candidate":
            raise CatalogError("Somente candidatos validados podem ser armazenados")
        source = candidate["source"]
        if data_kind not in ("source", "synthetic"):
            raise CatalogError("Natureza da captura inválida")
        version = candidate["publication"]["id"] + f"-a2-{data_kind}"
        if not ID_PATTERN.fullmatch(version) or len(recorded) != len(candidate["captures"]):
            raise CatalogError("Identidade ou cobertura de captura inválida")
        files, receipts = {}, []
        for index, ((url, data), receipt) in enumerate(zip(recorded, candidate["captures"])):
            name = "official.parquet" if source == "SIOP" and index == 1 else f"evidence-{index:03}.bin"
            if url != receipt["url"] or sha256(data).hexdigest() != receipt["sha256"] or len(data) != receipt["bytes"]:
                raise CatalogError("Captura não confere com proveniência")
            files[name] = data
            receipts.append({**receipt, "filename": name})
        if source == "SIOP":
            if not candidate.get("checksum_verified") or "official.parquet" not in files:
                raise CatalogError("SIOP sem checksum confirmado")
            analytical_name = "official.parquet"
        elif source == "SICONFI" and isinstance(derived, bytes):
            analytical_name = "report.parquet"
            files[analytical_name] = derived
        elif source == "STATE_LEGAL" and isinstance(derived, bytes):
            analytical_name = "legal.parquet"
            files[analytical_name] = derived
        else:
            raise CatalogError("Fonte ou partição não suportada")
        manifest = {key: candidate[key] for key in
                    ("status", "source", "scope", "publication", "row_count", "amounts_brl", "period", "annex", "checksum_verified", "indicator_projection", "legal_projection", "document_locator")
                    if key in candidate}
        manifest.update(version=version, schema_version=2, data_kind=data_kind, captures=receipts,
                        analytical=_file_info(analytical_name, files[analytical_name]),
                        files=[_file_info(name, data) for name, data in sorted(files.items())])
        files["manifest.json"] = _json_bytes(manifest)
        destination = self.root / version
        with self._locked():
            if destination.exists():
                self.load(version, verify=True)
                return version
            if self.usage_bytes() + sum(len(data) for data in files.values()) > self.max_bytes:
                raise CatalogError("Orçamento de disco excedido; evidências anteriores foram preservadas")
            staging = Path(tempfile.mkdtemp(prefix=".staging-", dir=self.root))
            try:
                for name, data in files.items():
                    with (staging / name).open("xb") as stream:
                        stream.write(data)
                        stream.flush()
                        os.fsync(stream.fileno())
                _fsync_dir(staging)
                staging.rename(destination)
                _fsync_dir(self.root)
            finally:
                if staging.exists():
                    shutil.rmtree(staging)
        self.load(version, verify=True)
        return version


def _recording(fetch):
    captured = []
    def recording_fetch(url, limit):
        data = fetch(url, limit)
        captured.append((url, data))
        return data
    return captured, recording_fetch


def stage_siop(catalog: Catalog, year: int, *, fetch: Fetch = get_bytes):
    from ploa.adapters.sources.siop import read_siop
    recorded, recording_fetch = _recording(fetch)
    candidate = read_siop(year, fetch=recording_fetch)
    return catalog._stage(candidate, recorded, data_kind="source" if fetch is get_bytes else "synthetic")


def stage_rreo(catalog: Catalog, year: int, state: str, period: int, *, fetch: Fetch = get_bytes, annex="RREO-Anexo 01"):
    import pyarrow as pa
    import pyarrow.parquet as pq
    from ploa.adapters.sources.siconfi import read_rreo
    recorded, recording_fetch = _recording(fetch)
    candidate = read_rreo(year, state, period, fetch=recording_fetch, annex=annex)
    schema = pa.schema([("ordinal", pa.int64())] +
                       [(field, pa.string()) for field in ("anexo", "rotulo", "coluna", "cod_conta", "conta", "value")])
    from ploa.domain.state_indicators import indicators
    if annex=="RREO-Anexo 01":
        candidate["indicator_projection"] = indicators(year, candidate["cells"])
    table = pa.Table.from_pylist([{"ordinal": i, **cell} for i, cell in enumerate(candidate["cells"])], schema=schema)
    out = pa.BufferOutputStream()
    pq.write_table(table, out, compression="zstd")
    return catalog._stage(candidate, recorded, derived=out.getvalue().to_pybytes(),
                          data_kind="source" if fetch is get_bytes else "synthetic")


def verify_indicator_projection(version: Version):
    """Homologação de operador: conciliar a projeção com o JSON original retido.

    Não reescreve manifestos antigos. A versão precisa ter sido carregada com
    verify=True pelo chamador; a revisão fixa o hash do manifesto inteiro.
    """
    m=version.manifest
    if "indicator_projection" not in m:
        return  # compatibilidade legada; consulta limitada via DuckDB.
    if m["source"]!="SICONFI":
        raise CatalogError("Projeção estadual em fonte incompatível")
    from decimal import Decimal
    from ploa.adapters.sources.siconfi import FIELDS, _value
    from ploa.domain.state_indicators import indicators
    cells=[]
    try:
        for receipt in m["captures"]:
            original=json.loads((version.path.parent/receipt["filename"]).read_bytes(),parse_float=Decimal)
            for item in original["items"]:
                cells.append({**{field:item[field] for field in FIELDS},"value":_value(item["valor"])})
        if len(cells)!=m["row_count"] or indicators(m["publication"]["fiscal_year"],cells)!=m["indicator_projection"]:
            raise CatalogError("Projeção dos indicadores não concilia com o JSON original")
    except (ValueError, KeyError, TypeError, OSError) as exc:
        raise CatalogError("Projeção dos indicadores não conciliada") from exc


def verify_state_function_report(version: Version):
    """Antes da aprovação, concilia o Parquet com os JSON originais e o Anexo 02."""
    m=version.manifest
    if m.get("annex")!="RREO-Anexo 02" or m["source"]!="SICONFI":
        return
    import pyarrow.parquet as pq
    from decimal import Decimal
    from ploa.adapters.sources.siconfi import FIELDS, _value
    from ploa.domain.state_functions import functions
    try:
        original=[]
        for receipt in m["captures"]:
            page=json.loads((version.path.parent/receipt["filename"]).read_bytes(),parse_float=Decimal)
            for item in page["items"]:
                original.append({**{field:item[field] for field in FIELDS},"value":_value(item["valor"])})
        derived=pq.read_table(version.path).to_pylist()
        if len(original)!=m["row_count"] or derived!=[{"ordinal":i,**cell} for i,cell in enumerate(original)]:
            raise CatalogError("Anexo 02 não concilia com evidência original")
        report=functions(m["publication"]["fiscal_year"],original)
        if not any(value is not None for value in report["totals_brl"].values()):
            raise CatalogError("Nenhuma etapa do Anexo 02 conciliada")
    except (KeyError,ValueError,TypeError,OSError) as exc:
        raise CatalogError("Anexo 02 não verificável") from exc


def stage_state_legal(catalog: Catalog, *, stage: str, fetch: Fetch = get_bytes):
    """Piloto de operador; não habilita publicação na API."""
    import pyarrow as pa
    import pyarrow.parquet as pq
    from decimal import Decimal
    from ploa.adapters.sources.state_legal import read_pr_document
    candidate, raw=read_pr_document(stage,fetch=fetch)
    rows=candidate["legal_projection"]["rows"]
    schema=pa.schema([("scope",pa.string()),("revenue",pa.decimal128(24,2)),("expense",pa.decimal128(24,2))])
    table=pa.Table.from_pylist([{"scope":k,"revenue":Decimal(v["revenue"]),"expense":Decimal(v["expense"])}
                               for k,v in rows.items()],schema=schema)
    out=pa.BufferOutputStream()
    pq.write_table(table,out,compression="zstd")
    return catalog._stage(candidate,[(candidate["captures"][0]["url"],raw)],derived=out.getvalue().to_pybytes(),
                          data_kind="source" if fetch is get_bytes else "synthetic")


def _read_state_legal(catalog, version_id):
    import duckdb
    from ploa.domain.state_legal import LegalBudget
    from ploa.adapters.analytics.engine import AnalyticsEngine
    from ploa.adapters.sources.state_legal import read_pr_document, PR_2026
    version=catalog.load(version_id,verify=True)
    m=version.manifest
    if m["source"]!="STATE_LEGAL":
        raise CatalogError("Versão não é documento legal")
    try:
        budget=LegalBudget.from_projection(m["legal_projection"])
        if (m["publication"]["jurisdiction"],m["publication"]["fiscal_year"],m["annex"],m["scope"])!=(
                "BR-"+budget.uf,budget.year,budget.stage,budget.basis):
            raise CatalogError("Projeção fora do escopo do documento")
        receipts=m["captures"]
        if len(receipts)!=1 or receipts[0]["filename"]!="evidence-000.bin":
            raise CatalogError("Original legal ausente ou ambíguo")
        spec=PR_2026[budget.stage]
        raw_path=version.path.parent / receipts[0]["filename"]
        with raw_path.open("rb") as stream:
            raw=stream.read(spec["limit"]+1)
        candidate,_=read_pr_document(budget.stage,fetch=lambda *_:raw)
        for key in ("publication","annex","scope","row_count","legal_projection","document_locator"):
            if candidate[key]!=m[key]:
                raise CatalogError("Original legal não corresponde ao manifesto")
        for key in ("url","bytes","sha256"):
            if candidate["captures"][0][key]!=receipts[0][key]:
                raise CatalogError("Recibo legal não corresponde ao original")
        engine=AnalyticsEngine(catalog)
        with engine._connection(version.path) as con:
            rows=con.execute("SELECT scope, revenue, expense FROM read_parquet(?)",[str(version.path)]).fetchall()
        actual={scope:{"revenue":format(revenue,".2f"),"expense":format(expense,".2f")} for scope,revenue,expense in rows}
        if len(rows)!=m["row_count"] or len(actual)!=len(rows) or actual!=budget.projection()["rows"]:
            raise CatalogError("Parquet legal não concilia com projeção")
        if catalog.load(version_id).fingerprint!=version.fingerprint:
            raise CatalogError("Versão mudou durante consulta")
        return budget,m
    except CatalogError:
        raise
    except (ValueError,KeyError,TypeError,AttributeError,OSError,duckdb.Error) as exc:
        raise CatalogError("Documento legal incompatível ou inválido") from exc


def compare_state_legal(catalog: Catalog, proposal, law, *, rreo=None):
    from ploa.domain.state_legal import reconcile, alongside_execution
    from ploa.adapters.analytics.engine import AnalyticsEngine
    p,pm=_read_state_legal(catalog,proposal)
    l,lm=_read_state_legal(catalog,law)
    if pm["data_kind"]!=lm["data_kind"]:
        raise CatalogError("Não misturar documentos oficiais e sintéticos")
    comparison=reconcile(p,l)
    documents={"PLOA":{"locator":pm["document_locator"],"captures":pm["captures"]},
               "LOA":{"locator":lm["document_locator"],"captures":lm["captures"]}}
    if rreo is not None:
        v=catalog.load(rreo,verify=True);m=v.manifest
        if m["source"]!="SICONFI" or m["data_kind"]!=pm["data_kind"]:
            raise CatalogError("Execução precisa ser RREO de mesma natureza")
        projection=AnalyticsEngine(catalog).state_summary(rreo)
        if catalog.load(rreo).fingerprint!=v.fingerprint:
            raise CatalogError("RREO mudou durante consulta")
        documents["RREO"]={"locator":"RREO Anexo 01, linhas I e VIII","captures":m["captures"]}
        comparison=alongside_execution(comparison,{"uf":m["publication"]["jurisdiction"].removeprefix("BR-"),
                "year":m["publication"]["fiscal_year"],"period":m["period"],"version":rreo,"indicators":projection})
    return {"status":"candidate","synthetic":pm["data_kind"]=="synthetic","versions":{"PLOA":proposal,"LOA":law},
            "comparison":comparison,"documents":documents}
