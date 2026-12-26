"""Servidor de homologação exclusivamente sintético; não é entrada de produção."""
import os
from pathlib import Path
import resource
from time import monotonic

from ploa.adapters.analytics.catalog import Catalog
from ploa.adapters.rate_limit import RateLimiter
from ploa.adapters.http import create_app
from ploa.load_fixture import MARKER_NAME,MARKER

CGROUP=Path("/sys/fs/cgroup")


def _read(path):
    try:
        return path.read_text().strip()
    except OSError:return None


def _int(value):
    try:return int(value)
    except (TypeError,ValueError):return None


def _keyvals(raw):
    if raw is None:return {}
    return {parts[0]:_int(parts[1]) for line in raw.splitlines() if len(parts:=line.split())==2}


def cgroup_metrics(root=CGROUP):
    cpu=_keyvals(_read(root/"cpu.stat"))
    events=_keyvals(_read(root/"memory.events"))
    io=_read(root/"io.stat")
    io_totals={}
    if io is not None:
        for line in io.splitlines():
            for part in line.split()[1:]:
                if "=" in part:
                    key,value=part.split("=",1)
                    if _int(value) is not None:io_totals[key]=io_totals.get(key,0)+int(value)
    return {"at":monotonic(),"memory_current":_int(_read(root/"memory.current")),
            "memory_peak":_int(_read(root/"memory.peak")),"memory_max":_int(_read(root/"memory.max")),
            "cpu_max":_read(root/"cpu.max"),"cpu_usage_usec":cpu.get("usage_usec"),
            "cpu_throttled_usec":cpu.get("throttled_usec"),"nr_throttled":cpu.get("nr_throttled"),
            "oom":events.get("oom"),"oom_kill":events.get("oom_kill"),
            "io_read_bytes":io_totals.get("rbytes"),"io_write_bytes":io_totals.get("wbytes"),
            "process_peak_rss_bytes":resource.getrusage(resource.RUSAGE_SELF).ru_maxrss*1024}


def create_benchmark_app(catalog_root, profile):
    if profile not in ("default","extended"):
        raise ValueError("Perfil de homologação inválido")
    catalog=Catalog(Path(catalog_root),create=False)
    marker=catalog.root/MARKER_NAME
    if marker.is_symlink() or _read(marker)!=MARKER.strip():
        raise ValueError("Catálogo não marcado para homologação")
    versions=catalog.versions()
    if not versions or any(catalog.load(v).manifest.get("data_kind")!="synthetic" for v in versions):
        raise ValueError("Homologação recusa catálogo com material não sintético")
    # Somente este entrypoint pode elevar o limite; o default de produção fica intacto.
    global_rate=20 if profile=="default" else 60
    limiter=RateLimiter(global_rate=global_rate)
    app=create_app(catalog_root=catalog.root,allow_synthetic=True,limiter=limiter)
    if app.state.analytics_engine is None:
        raise ValueError("Motor analítico não configurado")
    @app.get("/__benchmark__/metrics",include_in_schema=False)
    def metrics():
        return {"synthetic":True,"profile":profile,"global_rate":global_rate,
                "cache":app.state.analytics_engine.cache.stats(),"resources":cgroup_metrics(),
                "limiter_clients":limiter.client_count}
    return app


def app_factory():
    if os.environ.get("PLOA_LOADTEST_ONLY")!="1":
        raise ValueError("Entry point exclusivo de homologação; requer PLOA_LOADTEST_ONLY=1")
    return create_benchmark_app(os.environ["PLOA_LOADTEST_CATALOG_DIR"],os.environ.get("PLOA_LOADTEST_PROFILE","default"))
