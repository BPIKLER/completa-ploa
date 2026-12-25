"""Cache de resultados em bytes: TTL/LRU, limite de cardinalidade, single-flight."""
from collections import OrderedDict
from concurrent.futures import Future
from threading import Lock
from time import monotonic
from typing import Callable, Hashable


class CacheBusy(RuntimeError):
    """Limite de consultas distintas em processamento atingido."""


class ByteTTLCache:
    def __init__(self, max_bytes=8 * 1024 * 1024, max_entries=256, ttl_seconds=300,
                 max_inflight=16, wait_seconds=10, clock=monotonic):
        if min(max_bytes, max_entries, ttl_seconds, max_inflight, wait_seconds) <= 0:
            raise ValueError("Limites do cache devem ser positivos")
        self._max_bytes, self._max_entries, self._ttl = max_bytes, max_entries, ttl_seconds
        self._max_inflight, self._wait, self._clock = max_inflight, wait_seconds, clock
        self._entries: OrderedDict[Hashable, tuple[float, bytes]] = OrderedDict()
        self._flights: dict[Hashable, Future] = {}
        self._bytes = 0
        self._counts = dict(hits=0, misses=0, coalesced=0, evictions=0, expired=0, errors=0, oversize=0)
        self._lock = Lock()

    def _remove(self, key, reason):
        _, value = self._entries.pop(key)
        self._bytes -= len(value)
        self._counts[reason] += 1

    def _expire(self):
        now = self._clock()
        for key in list(self._entries):
            if self._entries[key][0] <= now:
                self._remove(key, "expired")

    def get_or_load(self, key: Hashable, loader: Callable[[], bytes]) -> bytes:
        with self._lock:
            self._expire()
            if key in self._entries:
                self._counts["hits"] += 1
                self._entries.move_to_end(key)
                return self._entries[key][1]
            future = self._flights.get(key)
            owner = future is None
            if owner:
                if len(self._flights) >= self._max_inflight:
                    raise CacheBusy("Muitas consultas distintas em processamento")
                self._counts["misses"] += 1
                future = Future()
                self._flights[key] = future
            else:
                self._counts["coalesced"] += 1
        if not owner:
            return future.result(timeout=self._wait)
        try:
            data = loader()
            if not isinstance(data, bytes):
                raise TypeError("Cache aceita somente bytes imutáveis")
            with self._lock:
                self._expire()
                if len(data) <= self._max_bytes:
                    while self._entries and (self._bytes + len(data) > self._max_bytes
                                             or len(self._entries) >= self._max_entries):
                        self._remove(next(iter(self._entries)), "evictions")
                    self._entries[key] = (self._clock() + self._ttl, data)
                    self._bytes += len(data)
                else:
                    self._counts["oversize"] += 1
                future.set_result(data)
                self._flights.pop(key)
            return data
        except BaseException as error:
            with self._lock:
                self._counts["errors"] += 1
                future.set_exception(error)
                self._flights.pop(key)
            raise

    def stats(self) -> dict:
        with self._lock:
            self._expire()
            return {**self._counts, "entries": len(self._entries), "bytes": self._bytes,
                    "max_payload_bytes": self._max_bytes, "inflight": len(self._flights)}
