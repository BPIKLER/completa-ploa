"""Servidor de E2E somente para catálogos sintéticos isolados, nunca produção."""
import os
from pathlib import Path

from ploa.adapters.analytics.catalog import Catalog
from ploa.adapters.analytics.publications import PublicationRegistry
from ploa.adapters.http import create_app
from ploa.adapters.rate_limit import RateLimiter


def create_web_fixture_app(root):
    catalog=Catalog(Path(root),create=False)
    versions=catalog.versions()
    if not versions or any(catalog.load(version,verify=True).manifest["data_kind"]!="synthetic" for version in versions):
        raise ValueError("E2E exige catálogo exclusivamente sintético e não vazio")
    if not PublicationRegistry(catalog).status(allow_synthetic=True)["active_publications"]:
        raise ValueError("E2E exige publicação sintética de teste")
    # Vários navegadores em um runner compartilham um IP de loopback. O propósito
    # deste servidor é verificar a UI, não cotas/escala; esses testes são separados.
    return create_app(catalog_root=catalog.root,allow_synthetic=True,
                      limiter=RateLimiter(per_client_rate=100,per_client_burst=200,
                                          global_rate=100,global_burst=200))


def app_factory():
    if os.environ.get("PLOA_WEBTEST_ONLY")!="1" or not os.environ.get("PLOA_WEBTEST_CATALOG_DIR"):
        raise ValueError("Entrada exclusiva de E2E: configuração sintética explícita obrigatória")
    return create_web_fixture_app(os.environ["PLOA_WEBTEST_CATALOG_DIR"])
