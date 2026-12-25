"""Adaptador HTTP: somente saúde e dados sintéticos, sem publicação oficial."""
from dataclasses import asdict

from fastapi import FastAPI, Response

from ploa.adapters.cache import BoundedTTLCache
from ploa.adapters.fixtures import FIXTURE, SyntheticBudgetReader
from ploa.application.overview import Overview, budget_overview

app = FastAPI(title="Completa/PLOA", version="0.1.0")
cache = BoundedTTLCache[Overview](max_entries=16, ttl_seconds=300)


@app.get("/healthz")
def health():
    return {"status": "ok"}


@app.get("/api/v1/fixtures/overview")
def fixture_overview(response: Response):
    key = (FIXTURE, "overview-v1")
    result = cache.get(key)
    if result is None:
        result = budget_overview(SyntheticBudgetReader(), FIXTURE)
        cache.set(key, result)
    response.headers["Cache-Control"] = "no-store"
    return {
        "synthetic": True,
        "publication": asdict(result.publication),
        "amounts_brl": {
            name: format(amount, "f") if amount is not None else None
            for name, amount in result.amounts
        },
    }
