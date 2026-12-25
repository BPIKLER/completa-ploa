"""Capturas limitadas, verificáveis e sem acesso de rede iniciado pelo visitante."""
from datetime import datetime, timezone
from hashlib import sha256
from typing import Callable
from urllib.error import URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

Fetch = Callable[[str, int], bytes]


class SourceError(ValueError):
    """Falha de origem, integridade, cobertura ou contrato."""


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def get_bytes(url: str, max_bytes: int) -> bytes:
    """GET de URLs construídas por adaptadores; redirecionamentos não são aceitos."""
    try:
        request = Request(url, headers={"User-Agent": "Completa-PLOA/0.2 (open source)", "Accept-Encoding": "identity"})
        with build_opener(_NoRedirect()).open(request, timeout=25) as response:
            data = response.read(max_bytes + 1)
    except (URLError, TimeoutError, OSError) as error:
        raise SourceError(f"Falha ao consultar fonte: {url}") from error
    if len(data) > max_bytes:
        raise SourceError("Resposta excedeu o limite da captura")
    return data


def capture(url: str, limit: int, fetch: Fetch) -> tuple[bytes, dict]:
    data = fetch(url, limit)
    if not isinstance(data, bytes) or not data or len(data) > limit:
        raise SourceError("Captura vazia, inválida ou acima do limite")
    return data, {
        "url": url,
        "sha256": sha256(data).hexdigest(),
        "bytes": len(data),
        "captured_at": datetime.now(timezone.utc).isoformat(),
    }


def validate_year(year: int) -> None:
    if type(year) is not int or not 2000 <= year <= datetime.now(timezone.utc).year:
        raise SourceError("Exercício fora do período consultável")
