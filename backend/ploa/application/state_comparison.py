"""Leituras federativas limitadas por recorte e revisão, sem chamadas a fontes."""
import json
from ploa.adapters.analytics.catalog import CatalogError
from ploa.adapters.analytics.result_cache import ByteTTLCache
from ploa.adapters.sources.siconfi import ANNEX, STATES
from ploa.domain.state_indicators import SCHEMA, SUPPORTED_YEARS


class StateComparison:
    def __init__(self, registry, engine, *, cache=None):
        self.registry=registry;self.engine=engine
        self.cache=cache if cache is not None else ByteTTLCache(max_bytes=512*1024,max_entries=32,ttl_seconds=15,max_inflight=2)

    def _entries(self, scopes, allow_synthetic):
        entries=self.registry.state_slices(scopes,allow_synthetic=allow_synthetic)
        for entry in entries:
            if entry['status']=='available':
                full=self.engine.state_summary(entry['version'])
                entry['indicators']={'metrics':{k:{'status':v['status'],'value':v['value']} for k,v in full['metrics'].items()},
                                     'percentages':full['percentages'],'mapping_year':full['mapping_year']}
            else:entry['indicators']=None
        return entries

    def _cached(self, key, compute):
        revision=self.registry.snapshot_revision()
        def load():
            payload=compute()
            if self.registry.snapshot_revision()!=revision:
                raise CatalogError('Registro mudou durante comparação')
            return json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode()
        data=self.cache.get_or_load((revision,*key),load)
        if self.registry.snapshot_revision()!=revision:
            raise CatalogError('Registro mudou durante comparação')
        return json.loads(data)

    def comparison(self, year, period, *, allow_synthetic=False):
        def load():
            states=self._entries([(uf,year,period) for uf in sorted(STATES)],allow_synthetic)
            return dict(year=year,period=period,annex=ANNEX,methodology=SCHEMA,states=states,
                        available_count=sum(e['status']=='available' for e in states))
        return self._cached(('comparison',year,period,allow_synthetic),load)

    def history(self, uf, year, period, *, allow_synthetic=False):
        def load():
            bscopes=[(uf,year,p) for p in range(1,7)]
            yscopes=[(uf,y,period) for y in sorted(SUPPORTED_YEARS)]
            scopes=list(dict.fromkeys([*bscopes,*yscopes]))
            entries={scope:entry for scope,entry in zip(scopes,self._entries(scopes,allow_synthetic))}
            return dict(uf=uf,year=year,period=period,annex=ANNEX,methodology=SCHEMA,
                        bimesters=[entries[s] for s in bscopes],years=[entries[s] for s in yscopes])
        return self._cached(('history',uf,year,period,allow_synthetic),load)
