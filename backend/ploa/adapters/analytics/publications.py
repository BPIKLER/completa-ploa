"""Registro local de aprovação e ativação: somente operações de operador gravam."""
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
import stat
from pathlib import Path
import tempfile

from ploa.adapters.analytics.catalog import Catalog, CatalogError, ID_PATTERN, _fsync_dir, _json_bytes, verify_indicator_projection, verify_state_function_report


class PublicationNotFound(LookupError):
    """Versão não publicada, não aprovada ou fora do escopo."""


def _now():
    return datetime.now(timezone.utc).isoformat()


def scope_key(source, jurisdiction, year, period=None, annex=None):
    return "|".join(map(str, (source, jurisdiction, year, period or "", annex or "")))


def manifest_scope(manifest):
    p = manifest["publication"]
    return scope_key(manifest["source"], p["jurisdiction"], p["fiscal_year"], manifest.get("period"), manifest.get("annex"))


def _manifest_digest(manifest):
    return sha256(_json_bytes(manifest)).hexdigest()


def _valid_text(text, limit):
    return isinstance(text, str) and 1 <= len(text.strip()) <= limit and not any(ord(c) < 32 for c in text)


class PublicationRegistry:
    MAX_REGISTRY_BYTES = 2 * 1024 * 1024
    def __init__(self, catalog: Catalog, *, coverage_cache=None):
        self.catalog = catalog
        self.path = catalog.root / "publication-registry.json"
        from ploa.adapters.analytics.result_cache import ByteTTLCache
        self._coverage_cache=coverage_cache if coverage_cache is not None else ByteTTLCache(
            max_bytes=512*1024,max_entries=32,ttl_seconds=15,max_inflight=4)


    def _read(self):
        if self.path.is_symlink():
            raise CatalogError("Registro simbólico não aceito")
        try:
            with self.path.open("rb") as stream:
                raw = stream.read(self.MAX_REGISTRY_BYTES+1)
        except FileNotFoundError:
            return {"schema_version":1, "reviews":{}, "active":{}, "activations":[]}
        except OSError as exc:
            raise CatalogError("Registro de publicações indisponível") from exc
        try:
            data = json.loads(raw)
            if len(raw)>self.MAX_REGISTRY_BYTES or data["schema_version"]!=1 or not isinstance(data["reviews"],dict) or not isinstance(data["active"],dict):
                raise CatalogError("Registro de publicações inválido")
            for version, review in data["reviews"].items():
                if not ID_PATTERN.fullmatch(version) or review["version"] != version or review["data_kind"] not in ("source","synthetic") or not _valid_text(review["scope"],250):
                    raise CatalogError("Revisão inválida")
                if (not _valid_text(review["manifest_sha256"],64) or len(review["manifest_sha256"])!=64
                        or not _valid_text(review["reviewed_at"],40) or not _valid_text(review["review_reference"],500)):
                    raise CatalogError("Metadados de revisão inválidos")
                if review.get("published_at") is not None and not _valid_text(review["published_at"],40):
                    raise CatalogError("Data de publicação inválida")
            if not isinstance(data.get("activations"),list):
                raise CatalogError("Histórico de ativações inválido")
            for event in data["activations"]:
                record=data["reviews"].get(event["version"])
                if not record or record["scope"]!=event["scope"] or not record.get("published_at") or not _valid_text(event["activated_at"],40):
                    raise CatalogError("Ativação inválida")
            for key, version in data["active"].items():
                item=data["reviews"].get(version)
                if not item or item["scope"]!=key or not item.get("published_at"):
                    raise CatalogError("Ponteiro ativo inconsistente")
            return data
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            if isinstance(exc,CatalogError):
                raise
            raise CatalogError("Registro de publicações inválido") from exc

    def _write(self, data):
        raw=_json_bytes(data)
        if len(raw)>self.MAX_REGISTRY_BYTES or self.catalog.usage_bytes()+len(raw)>self.catalog.max_bytes:
            raise CatalogError("Orçamento do registro de publicação excedido")
        path=None
        try:
            with tempfile.NamedTemporaryFile(dir=self.catalog.root,prefix=".publication-",delete=False) as stream:
                path=Path(stream.name)
                stream.write(raw)
                stream.flush()
                os.fsync(stream.fileno())
            # Gravações de operador têm acesso ao catálogo; servidor usa volume somente leitura.
            path.chmod(0o640)
            os.replace(path,self.path)
            _fsync_dir(self.catalog.root)
        finally:
            if path and path.exists():
                path.unlink()

    def _manifest(self, version, record, verify=False):
        loaded=self.catalog.load(version,verify=verify)
        m=loaded.manifest
        if (m.get("data_kind")!=record["data_kind"] or record["manifest_sha256"]!=_manifest_digest(m)
                or manifest_scope(m)!=record["scope"]):
            raise CatalogError("Manifesto alterado após revisão")
        return m

    def approve(self, version, *, reviewer, review_reference, reason, allow_synthetic=False):
        if not all(_valid_text(s,n) for s,n in ((reviewer,120),(review_reference,500),(reason,500))):
            raise ValueError("Revisor, referência da revisão e justificativa são obrigatórios")
        with self.catalog._locked():
            data=self._read()
            loaded=self.catalog.load(version,verify=True)
            m=loaded.manifest
            if m["source"]=="STATE_LEGAL":
                raise ValueError("Piloto legal: aprovação pública bloqueada até homologação do contrato")
            verify_indicator_projection(loaded)
            verify_state_function_report(loaded)
            kind=m.get("data_kind")
            if kind not in ("source","synthetic") or (kind=="synthetic" and not allow_synthetic):
                raise ValueError("Captura legada sem classificação ou sintética não pode ser aprovada")
            if version in data["reviews"]:
                raise ValueError("Versão já revisada; o registro é imutável")
            record={"version":version,"data_kind":kind,"scope":manifest_scope(m),"manifest_sha256":_manifest_digest(m),
                    "reviewer":reviewer,"review_reference":review_reference,"reason":reason,
                    "reviewed_at":_now(),"published_at":None}
            data["reviews"][version]=record
            self._write(data)
            return record

    def activate(self, version, *, allow_synthetic=False):
        with self.catalog._locked():
            data=self._read()
            record=data["reviews"].get(version)
            if not record or (record["data_kind"]=="synthetic" and not allow_synthetic):
                raise PublicationNotFound("Versão não aprovada")
            self._manifest(version,record,verify=True)
            if data["active"].get(record["scope"]) == version:
                return record
            now=_now()
            if not record["published_at"]:
                record["published_at"]=now
            data["active"][record["scope"]]=version
            data["activations"].append({"scope":record["scope"],"version":version,"activated_at":now})
            self._write(data)
            return record

    def _view(self, version, data, allow_synthetic):
        record=data["reviews"].get(version)
        if not record or not record.get("published_at") or (record["data_kind"]=="synthetic" and not allow_synthetic):
            raise PublicationNotFound("Publicação não encontrada")
        m=self._manifest(version,record)
        info={key:m[key] for key in ("source","scope","publication","row_count","period","annex","checksum_verified") if key in m}
        info.update(version=version,status="published",synthetic=record["data_kind"]=="synthetic",
                    reviewed_at=record["reviewed_at"],published_at=record["published_at"],
                    manifest_sha256=record["manifest_sha256"],review_reference=record["review_reference"],
                    active=data["active"].get(record["scope"])==version,
                    last_activated_at=next((event["activated_at"] for event in reversed(data["activations"]) if event["version"]==version),None),
                    captures=[{key:receipt[key] for key in ("url","sha256","bytes","captured_at")} for receipt in m["captures"]])
        return info

    def resolve(self, scope=None, version=None, *, allow_synthetic=False):
        data=self._read()
        if version is None:
            version=data["active"].get(scope)
        if not version:
            raise PublicationNotFound("Publicação não encontrada")
        info=self._view(version,data,allow_synthetic)
        if scope is not None and data["reviews"][version]["scope"]!=scope:
            raise PublicationNotFound("Publicação não encontrada no escopo solicitado")
        return info

    def list(self, *, limit=50, offset=0, allow_synthetic=False):
        data=self._read()
        versions=[v for v,r in data["reviews"].items() if r.get("published_at") and (allow_synthetic or r["data_kind"]=="source")]
        versions.sort(key=lambda v:(data["reviews"][v]["published_at"],v),reverse=True)
        return {"total":len(versions),"limit":limit,"offset":offset,
                "items":[self._view(v,data,allow_synthetic) for v in versions[offset:offset+limit]]}

    def _coverage_revision(self):
        """Identidade do arquivo trocado por rename atômico a cada gravação."""
        try:
            st=self.path.lstat()
        except FileNotFoundError:
            return None
        except OSError as exc:
            raise CatalogError("Registro indisponível") from exc
        if not stat.S_ISREG(st.st_mode):
            raise CatalogError("Registro de publicação não regular")
        return (st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_ctime_ns)

    def state_coverage(self, year, period, *, allow_synthetic=False):
        """Metadados descartáveis 15s, invalidação imediata por revisão do registro."""
        revision=self._coverage_revision()
        key=(revision,year,period,allow_synthetic)
        def load():
            data=self._build_state_coverage(year,period,allow_synthetic=allow_synthetic)
            if self._coverage_revision()!=revision:
                raise CatalogError("Registro mudou durante consulta de cobertura")
            return _json_bytes(data)
        payload=self._coverage_cache.get_or_load(key,load)
        if self._coverage_revision()!=revision:
            raise CatalogError("Registro mudou durante consulta de cobertura")
        return json.loads(payload)

    def state_slices(self, scopes, *, allow_synthetic=False):
        """Um snapshot da revisão; scopes são definidos pelo serviço, não pelo visitante."""
        from ploa.adapters.sources.siconfi import ANNEX, STATES
        if not 1<=len(scopes)<=27 or len(set(scopes))!=len(scopes):
            raise ValueError("Escopo estadual excede o limite")
        data=self._read()
        result=[]
        for uf,year,period in scopes:
            if uf not in STATES or not 2000<=year<=2200 or period not in range(1,7):
                raise ValueError("Escopo estadual inválido")
            version=data["active"].get(scope_key("SICONFI",f"BR-{uf}",year,period,ANNEX))
            base=dict(uf=uf,year=year,period=period)
            if not version or (data["reviews"][version]["data_kind"]=="synthetic" and not allow_synthetic):
                result.append(dict(**base,status="unavailable",version=None,row_count=None,published_at=None,synthetic=None))
                continue
            record=data["reviews"][version]
            manifest=self._manifest(version,record)
            result.append(dict(**base,status="available",version=version,row_count=manifest["row_count"],
                               published_at=record["published_at"],synthetic=record["data_kind"]=="synthetic"))
        return result

    def snapshot_revision(self):
        return self._coverage_revision()

    def _build_state_coverage(self, year, period, *, allow_synthetic=False):
        from ploa.adapters.sources.siconfi import ANNEX, STATES
        states=self.state_slices([(uf,year,period) for uf in sorted(STATES)],allow_synthetic=allow_synthetic)
        for item in states:
            item.pop("year");item.pop("period")
        return dict(year=year,period=period,annex=ANNEX,states=states,
                    available_count=sum(item["status"]=="available" for item in states))

    def status(self, *, allow_synthetic=False):
        data=self._read()
        active=[v for v in data["active"].values() if allow_synthetic or data["reviews"][v]["data_kind"]=="source"]
        return {"status":"ready" if active else "awaiting_publication","active_publications":len(active),
                "last_publication_at":max((data["reviews"][v]["published_at"] for v in active),default=None),
                "last_activation_at":max((event["activated_at"] for event in data["activations"] if allow_synthetic or data["reviews"][event["version"]]["data_kind"]=="source"),default=None)}
