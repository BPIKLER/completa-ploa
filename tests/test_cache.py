import unittest

from ploa.adapters.cache import BoundedTTLCache


class CacheTests(unittest.TestCase):
    def setUp(self):
        self.now = 0.0
        self.cache = BoundedTTLCache(max_entries=2, ttl_seconds=5, clock=lambda: self.now)

    def test_hit_and_expiry(self):
        self.cache.set(("v1", "overview"), "v1-result")
        self.assertEqual(self.cache.get(("v1", "overview")), "v1-result")
        self.now = 5
        self.assertIsNone(self.cache.get(("v1", "overview")))

    def test_older_publication_not_reused_for_newer(self):
        self.cache.set(("v1", "overview"), "v1-result")
        self.assertIsNone(self.cache.get(("v2", "overview")))

    def test_lru_bounds_cache(self):
        self.cache.set("a", 1)
        self.cache.set("b", 2)
        self.cache.get("a")
        self.cache.set("c", 3)
        self.assertIsNone(self.cache.get("b"))
        self.assertEqual(self.cache.get("a"), 1)

    def test_invalid_configuration(self):
        with self.assertRaises(ValueError):
            BoundedTTLCache(max_entries=0, ttl_seconds=1)
        with self.assertRaises(ValueError):
            BoundedTTLCache(max_entries=1, ttl_seconds=0)
