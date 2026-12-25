"""Cache local descartável; limitado por entradas, não por bytes."""
from collections import OrderedDict
from threading import Lock
from time import monotonic
from typing import Callable, Hashable, TypeVar, Generic

T = TypeVar("T")


class BoundedTTLCache(Generic[T]):
    def __init__(self, max_entries: int, ttl_seconds: float, clock: Callable[[], float] = monotonic):
        if max_entries < 1 or ttl_seconds <= 0:
            raise ValueError("Limites de cache devem ser positivos")
        self._max_entries = max_entries
        self._ttl = ttl_seconds
        self._clock = clock
        self._entries: OrderedDict[Hashable, tuple[float, T]] = OrderedDict()
        self._lock = Lock()

    def get(self, key: Hashable) -> T | None:
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            expiry, value = entry
            if self._clock() >= expiry:
                del self._entries[key]
                return None
            self._entries.move_to_end(key)
            return value

    def set(self, key: Hashable, value: T) -> None:
        with self._lock:
            self._entries[key] = (self._clock() + self._ttl, value)
            self._entries.move_to_end(key)
            while len(self._entries) > self._max_entries:
                self._entries.popitem(last=False)
