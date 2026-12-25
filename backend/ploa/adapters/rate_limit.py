"""Token bucket local, limitação global e por cliente; sem dados persistidos."""
from collections import OrderedDict
from math import ceil
from threading import Lock
from time import monotonic


class RateLimiter:
    def __init__(self, per_client_rate=2, per_client_burst=60, global_rate=20, global_burst=120,
                 max_clients=2048, clock=monotonic):
        if min(per_client_rate,per_client_burst,global_rate,global_burst,max_clients)<=0:
            raise ValueError("Limites inválidos")
        self._rate,self._burst=per_client_rate,per_client_burst
        self._global_rate,self._global_burst=global_rate,global_burst
        self._max_clients,self._clock=max_clients,clock
        self._global=(float(global_burst),clock())
        self._clients=OrderedDict()
        self._lock=Lock()

    @property
    def client_count(self):
        with self._lock:
            return len(self._clients)

    @staticmethod
    def _refill(bucket,now,rate,burst):
        return min(burst,bucket[0]+max(0,now-bucket[1])*rate)

    def check(self, client):
        with self._lock:
            now=self._clock()
            global_tokens=self._refill(self._global,now,self._global_rate,self._global_burst)
            client_tokens=self._refill(self._clients.get(client,(float(self._burst),now)),now,self._rate,self._burst)
            retry=max((1-global_tokens)/self._global_rate,(1-client_tokens)/self._rate,0)
            if retry>0:
                self._global=(global_tokens,now)
                if client in self._clients:
                    self._clients[client]=(client_tokens,now)
                return max(1,ceil(retry))
            if client not in self._clients and len(self._clients)>=self._max_clients:
                self._clients.popitem(last=False)
            self._clients[client]=(client_tokens-1,now)
            self._clients.move_to_end(client)
            self._global=(global_tokens-1,now)
            return None
