"""Carga HTTP aberta e reproduzível, exclusivamente na homologação sintética isolada."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from decimal import Decimal
from fractions import Fraction
from http.client import HTTPConnection, HTTPException, RemoteDisconnected, IncompleteRead
import json
from math import ceil
from pathlib import Path
from random import Random
from threading import Event, Lock, Thread, local
from time import perf_counter, sleep
from urllib.parse import urlencode, urlsplit

from ploa.load_model import monthly_scenario, scenarios
from ploa.adapters.sources.siconfi import STATES, ANNEX
from ploa.domain.state_indicators import METRICS as INDICATOR_METRICS, SUPPORTED_YEARS, SCHEMA

METRICS="/__benchmark__/metrics"
MAX_RESPONSE=2*1024*1024
SLO_P95_MS=500
SLO_SUCCESS_PCT=99


@dataclass(frozen=True)
class RequestSpec:
    path:str
    kind:str
    version:str|None=None
    rows:int|None=None
    paid:str|None=None
    cells:int|None=None
    coverage:tuple[tuple[str,str],...]|None=None
    history:tuple[tuple[int,int,str],...]|None=None


@dataclass(frozen=True)
class Sample:
    kind:str
    status:int|str
    service_ms:float|None
    e2e_ms:float|None
    body_bytes:int
    dispatch_lag_ms:float
    transport_kind:str|None=None


def validate_target(value):
    p=urlsplit(value)
    if (p.scheme!="http" or p.hostname not in ("ploa-load-api","127.0.0.1") or p.username or p.password
            or p.path not in ("","/") or p.query or p.fragment or p.port is None
            or (p.hostname=="ploa-load-api" and p.port!=8080)):
        raise ValueError("Alvo deve ser o serviço isolado ploa-load-api:8080 ou loopback explícito")
    return p.hostname,p.port


def _federal(year, item, code=None, explicit=True):
    params={}
    if explicit:params["version"]=item["version"]
    rows=item["rows"]
    if code is not None:
        params["function"]=f"{code:02}"
        rows=rows//29+int(code<=rows%29)
    path=f"/api/v1/federal/{year}/overview"
    return RequestSpec(path+("?" + urlencode(params) if params else ""), "federal",item["version"],rows,
                       format(Decimal("100.10")*rows,".2f"))


def _state(item, *, page=0, account=None, explicit=True):
    params={"limit":25,"offset":page*25}
    if explicit:params["version"]=item["version"]
    rows=item["rows"]
    if account is not None:
        params["account"]=account
        rows=6 # fixture: cada conta aparece nas seis colunas
    cells=min(25,max(0,rows-page*25))
    path=f'/api/v1/states/{item["uf"]}/{item["year"]}/rreo/{item["period"]}/cells?'+urlencode(params)
    return RequestSpec(path,"state",item["version"],rows,cells=cells)


def make_probes(index):
    years=sorted(index["federal"])
    probes=[_federal(years[i%len(years)],index["federal"][years[i%len(years)]],i+1) for i in range(16)]
    for i in range(8):
        probes.append(_state(index["states"][i%len(index["states"])],page=i))
    return probes


def make_workload(index,count,seed):
    rng=Random(seed)
    years=sorted(index["federal"])
    states=index["states"]
    recent_states=[s for s in states if s["uf"] in ("PR","SP") and s["period"]==6] or states
    result=[]
    for i in range(count):
        # Mix: 10% catálogo, 10% cobertura, 10% comparação/evolução, 30% visão inicial,
        # 25% filtros/páginas, 10% evidência, 5% versão histórica. Concentração parcial.
        r=rng.random()
        if r<.10:
            item=rng.choice(states)
            expected=tuple(sorted((other["uf"],other["version"]) for other in states if other["year"]==item["year"] and other["period"]==item["period"]))
            result.append(RequestSpec(f'/api/v1/states/{item["year"]}/rreo/{item["period"]}/coverage',"coverage",coverage=expected))
        elif r<.20:
            result.append(RequestSpec("/api/v1/publications?limit=25&offset=0","catalog",rows=index["publications"]))
        elif r<.25:
            item=rng.choice(states)
            expected=tuple(sorted((other["uf"],other["version"]) for other in states if other["year"]==item["year"] and other["period"]==item["period"]))
            result.append(RequestSpec(f'/api/v1/states/{item["year"]}/rreo/{item["period"]}/comparison',"comparison",coverage=expected))
        elif r<.30:
            item=rng.choice(states)
            expected=tuple(sorted((other["year"],other["period"],other["version"]) for other in states if other["uf"]==item["uf"]))
            result.append(RequestSpec(f'/api/v1/states/{item["uf"]}/{item["year"]}/rreo/{item["period"]}/history',"history",history=expected))
        elif r<.45:
            year=years[-1] if rng.random()<.75 else rng.choice(years)
            result.append(_federal(year,index["federal"][year],explicit=bool(i%2)))
        elif r<.60:
            item=rng.choice(recent_states if rng.random()<.60 else states)
            result.append(_state(item,explicit=bool(i%2)))
        elif r<.75:
            year=years[-1] if rng.random()<.55 else rng.choice(years)
            result.append(_federal(year,index["federal"][year],rng.randint(1,29)))
        elif r<.85:
            item=rng.choice(states)
            if rng.random()<.5:result.append(_state(item,page=rng.randrange(0,ceil(item["rows"]/25))))
            else:result.append(_state(item,account=f"T{rng.randrange(115):03}"))
        elif r<.95:
            item=rng.choice([*index["federal"].values(),*states])
            result.append(RequestSpec("/api/v1/publications/"+item["version"],"provenance",item["version"],item["rows"]))
        else:
            item=index["historical"]
            result.append(_federal(item["year"],item))
    return result


def _summary_matches(entry,available):
    data=entry.get("indicators")
    if not available:return data is None
    return (isinstance(data,dict) and data.get("mapping_year")==entry.get("year") and
            isinstance(data.get("metrics"),dict) and set(data["metrics"])==set(INDICATOR_METRICS)
            and all(isinstance(m,dict) and m.get("status")=="available" and m.get("value")=="0.10" for m in data["metrics"].values())
            and data.get("percentages")==dict(revenue_realized="100.0",expense_committed="100.0",expense_liquidated="100.0",expense_paid="100.0"))


def validate_payload(spec,status,headers,body):
    if headers.get("cache-control")!="no-store":return False
    if status==429:
        try:return int(headers.get("retry-after","0"))>=1
        except ValueError:return False
    if status==503:return True
    if status!=200 or not isinstance(body,dict):return False
    if spec.kind=="catalog":
        items=body.get("items")
        return (body.get("total")==spec.rows and isinstance(items,list) and len(items)==min(25,spec.rows)
                and all(isinstance(item,dict) and item.get("synthetic") is True for item in items))
    if spec.kind in ("coverage","comparison"):
        items=body.get("states")
        expected=dict(spec.coverage or ())
        _,_,_,_,year,_,period,_=spec.path.split("/")
        if (not isinstance(items,list) or len(items)!=len(STATES) or body.get("available_count")!=len(expected)
                or body.get("year")!=int(year) or body.get("period")!=int(period) or body.get("annex")!=ANNEX):
            return False
        seen=set()
        for item in items:
            if not isinstance(item,dict) or item.get("uf") not in STATES or item["uf"] in seen:return False
            uf=item["uf"]
            seen.add(uf)
            if uf in expected:
                if item.get("status")!="available" or item.get("synthetic") is not True or item.get("version")!=expected[uf]:return False
            elif item.get("status")!="unavailable" or any(item.get(k) is not None for k in ("version","synthetic","row_count","published_at")):return False
            if spec.kind=="comparison":
                if item.get("year")!=int(year) or item.get("period")!=int(period) or not _summary_matches(item,uf in expected):return False
        return spec.kind=="coverage" or body.get("methodology")==SCHEMA
    if spec.kind=="history":
        _,_,_,_,uf,year,_,period,_=spec.path.split("/")
        year,period=int(year),int(period)
        if (body.get("uf"),body.get("year"),body.get("period"),body.get("annex"),body.get("methodology"))!=(uf,year,period,ANNEX,SCHEMA):return False
        expected={(y,p):v for y,p,v in spec.history or ()}
        for key,scopes in (("bimesters",[(year,p) for p in range(1,7)]),("years",[(y,period) for y in sorted(SUPPORTED_YEARS)])):
            entries=body.get(key)
            if not isinstance(entries,list) or len(entries)!=len(scopes):return False
            for entry,(y,p) in zip(entries,scopes):
                if not isinstance(entry,dict) or (entry.get("uf"),entry.get("year"),entry.get("period"))!=(uf,y,p):return False
                version=expected.get((y,p))
                if (entry.get("status")!=("available" if version else "unavailable") or entry.get("version")!=version
                    or entry.get("synthetic")!=(True if version else None) or not _summary_matches(entry,bool(version))):return False
        return True
    if spec.kind=="status":return body.get("status")=="ready"
    if body.get("synthetic") is not True or body.get("version")!=spec.version or body.get("row_count")!=spec.rows:
        return False
    if spec.kind=="federal":
        return isinstance(body.get("amounts_brl"),dict) and body["amounts_brl"].get("paid")==spec.paid
    if spec.kind=="state":
        cells=body.get("cells")
        return isinstance(cells,list) and len(cells)==spec.cells and all(isinstance(c,dict) and c.get("value")=="0.10" for c in cells)
    return spec.kind=="provenance" and body.get("review_reference")=="fixture:loadtest"


class Transport:
    def __init__(self,host,port):
        self.host,self.port=host,port
        self.local=local()
        self.connections=[]
        self.lock=Lock()

    def get(self,path,client=None):
        connection=getattr(self.local,"connection",None)
        if connection is None:
            connection=HTTPConnection(self.host,self.port,timeout=6)
            self.local.connection=connection
            with self.lock:self.connections.append(connection)
        headers={"Accept":"application/json","User-Agent":"PLOA-loadtest-synthetic/1"}
        if client:headers["X-Forwarded-For"]=client
        try:
            connection.request("GET",path,headers=headers)
            response=connection.getresponse()
            raw=response.read(MAX_RESPONSE+1)
            if len(raw)>MAX_RESPONSE:raise ValueError("Resposta excedeu o limite do executor")
            data=json.loads(raw)
            return response.status,{key.lower():value for key,value in response.getheaders()},data,len(raw)
        except BaseException:
            connection.close()
            raise

    def close(self):
        for connection in self.connections:connection.close()


def transport_category(err):
    # Somente classes permitidas: sem URLs, cabeçalhos, mensagens ou identificadores.
    if isinstance(err,RemoteDisconnected):return "remote_disconnected"
    if isinstance(err,IncompleteRead):return "incomplete_read"
    if isinstance(err,TimeoutError):return "timeout"
    if isinstance(err,ConnectionError):return "connection"
    if isinstance(err,(json.JSONDecodeError,UnicodeError)):return "decode"
    if isinstance(err,HTTPException):return "http_protocol"
    if isinstance(err,OSError):return "os_error"
    return "other"


def _sample(transport,spec,due,client):
    start=perf_counter()
    category=None
    try:
        status,headers,body,size=transport.get(spec.path,client)
        if not validate_payload(spec,status,headers,body):status="contract_error"
    except Exception as err:
        # Não reenviar silenciosamente: falhas de transporte contam contra o SLO.
        category=transport_category(err)
        status="transport_error";size=0
    end=perf_counter()
    return Sample(spec.kind,status,(end-start)*1000,(end-due)*1000,size,max(0,(start-due)*1000),category)


def latency_percentiles(values):
    v=sorted(values)
    def pick(p):return round(v[max(0,ceil(len(v)*p)-1)],3) if v else None
    return {"n":len(v),"p50_ms":pick(.50),"p95_ms":pick(.95),"p99_ms":pick(.99),"max_ms":round(v[-1],3) if v else None}


def report_samples(samples,*,offered_seconds,wall_seconds,target_rate):
    statuses=Counter(str(s.status) for s in samples)
    good=[s for s in samples if s.status==200]
    elapsed=max(offered_seconds,wall_seconds)
    groups={}
    for kind in sorted({s.kind for s in samples}):
        subset=[s for s in samples if s.kind==kind]
        ok=[s for s in subset if s.status==200]
        groups[kind]={"scheduled":len(subset),"success":len(ok),"p95_e2e_ms":latency_percentiles([s.e2e_ms for s in ok])["p95_ms"]}
    success_pct=round(100*len(good)/len(samples),3) if samples else 0
    p95=latency_percentiles([s.e2e_ms for s in good])
    return {"scheduled":len(samples),"target_rps":target_rate,"offered_seconds":round(offered_seconds,3),
            "wall_seconds":round(wall_seconds,3),"status_counts":dict(sorted(statuses.items())),
            "transport_errors":dict(sorted(Counter(s.transport_kind or "unknown" for s in samples if s.status=="transport_error").items())),
            "success":len(good),"success_pct":success_pct,"achieved_success_rps":round(len(good)/elapsed,3),
            "response_body_bytes":sum(s.body_bytes for s in samples),
            "successful_body_bytes":sum(s.body_bytes for s in good),
            "mean_success_body_bytes":round(sum(s.body_bytes for s in good)/len(good),1) if good else None,
            "success_e2e_latency":p95,"success_service_latency":latency_percentiles([s.service_ms for s in good]),
            "all_attempts_e2e_latency":latency_percentiles([s.e2e_ms for s in samples if s.e2e_ms is not None]),
            "dispatch_lag":latency_percentiles([s.dispatch_lag_ms for s in samples if s.status!="client_drop"]),
            "by_kind":groups,"slo_qualified":success_pct>=SLO_SUCCESS_PCT and p95["p95_ms"] is not None and p95["p95_ms"]<=SLO_P95_MS}


def resource_delta(samples):
    resources=[s for s in samples if isinstance(s,dict)]
    if len(resources)<2:return {"samples":len(resources)}
    first,last=resources[0],resources[-1]
    def delta(k):
        a,b=first.get(k),last.get(k)
        return max(0,b-a) if a is not None and b is not None else None
    def maxfield(k):
        present=[s[k] for s in resources if s.get(k) is not None]
        return max(present) if present else None
    seconds=last["at"]-first["at"]
    usage=delta("cpu_usage_usec")
    windows=[]
    for a,b in zip(resources,resources[1:]):
        elapsed=b["at"]-a["at"]
        if elapsed>0 and a.get("cpu_usage_usec") is not None and b.get("cpu_usage_usec") is not None:
            windows.append((b["cpu_usage_usec"]-a["cpu_usage_usec"])/elapsed/1e6)
    return {"samples":len(resources),"sampled_seconds":round(seconds,3),
            "average_vcpu":round(usage/seconds/1e6,4) if usage is not None and seconds>0 else None,
            "peak_sampled_vcpu":round(max(windows),4) if windows else None,
            "peak_sampled_memory_bytes":maxfield("memory_current"),"cgroup_peak_bytes_cumulative":maxfield("memory_peak"),
            "process_peak_rss_bytes_cumulative":maxfield("process_peak_rss_bytes"),
            "memory_limit_bytes":last.get("memory_max"),"cpu_max":last.get("cpu_max"),
            "read_bytes":delta("io_read_bytes"),"write_bytes":delta("io_write_bytes"),
            "throttled_periods":delta("nr_throttled"),"throttled_usec":delta("cpu_throttled_usec"),
            "oom_events":delta("oom"),"oom_kills":delta("oom_kill")}


def cache_delta(before,after):
    keys=("hits","misses","coalesced","evictions","expired","errors","oversize")
    d={k:after[k]-before[k] for k in keys}
    n=d["hits"]+d["misses"]+d["coalesced"]
    d["result_hit_pct"]=round(100*d["hits"]/n,3) if n else None
    d.update(entries=after["entries"],payload_bytes=after["bytes"],inflight=after["inflight"])
    return d


def read_metrics(host,port,profile):
    transport=Transport(host,port)
    try:
        code,_,data,_=transport.get(METRICS)
        if code!=200 or not isinstance(data,dict) or data.get("synthetic") is not True or data.get("profile")!=profile:
            raise ValueError("Alvo não é a instância sintética esperada")
        return data
    finally:transport.close()


def run_phase(host,port,profile,name,requests,rate,*,workers=16,single_client=None):
    before=read_metrics(host,port,profile)
    resources=[before["resources"]];monitor_failures=[]
    stop=Event()
    def monitor():
        while not stop.wait(1):
            try:resources.append(read_metrics(host,port,profile)["resources"])
            except Exception:monitor_failures.append(1)
    monitor_thread=Thread(target=monitor,daemon=True);monitor_thread.start()
    samples=[];pending=set()
    transport=Transport(host,port)
    start=perf_counter()
    try:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            for i,spec in enumerate(requests):
                due=start+i/rate
                delay=due-perf_counter()
                if delay>0:sleep(delay)
                completed={job for job in pending if job.done()}
                for job in completed:samples.append(job.result())
                pending-=completed
                if len(pending)>=workers*2:
                    samples.append(Sample(spec.kind,"client_drop",None,None,0,max(0,(perf_counter()-due)*1000)))
                    continue
                # Endereços de documentação exclusivamente para simular usuários no proxy confiável de CI.
                client=single_client or f"192.0.2.{i%240+1}"
                pending.add(pool.submit(_sample,transport,spec,due,client))
            for job in pending:samples.append(job.result())
        remaining=start+len(requests)/rate-perf_counter()
        if remaining>0:sleep(remaining)
    finally:
        stop.set();monitor_thread.join(timeout=8);transport.close()
    elapsed=perf_counter()-start
    after=read_metrics(host,port,profile);resources.append(after["resources"])
    result=report_samples(samples,offered_seconds=len(requests)/rate,wall_seconds=elapsed,target_rate=rate)
    result.update(name=name,cache=cache_delta(before["cache"],after["cache"]),resources=resource_delta(resources),
                  monitor_errors=len(monitor_failures),limiter_clients=after["limiter_clients"])
    # Registrar fase imediatamente; não perder medições se uma etapa posterior falhar.
    print("LOAD_PHASE "+json.dumps(result,ensure_ascii=False,separators=(",",":")),flush=True)
    return result


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base",default="http://ploa-load-api:8080")
    parser.add_argument("--index",type=Path,required=True)
    parser.add_argument("--profile",choices=("default","extended"),required=True)
    parser.add_argument("--require-constrained",action="store_true")
    parser.add_argument("--short-local",action="store_true",help="Apenas smoke de desenvolvimento; não usar para qualificar escala")
    args=parser.parse_args(argv)
    host,port=validate_target(args.base)
    if args.short_local and host!="127.0.0.1":parser.error("Smoke curto só em loopback")
    index=json.loads(args.index.read_text())
    if index.get("synthetic") is not True:parser.error("Índice deve ser sintético")
    for attempt in range(30):
        try:initial=read_metrics(host,port,args.profile);break
        except (OSError,ValueError):sleep(1)
    else:raise RuntimeError("Servidor sintético isolado indisponível")
    if initial["global_rate"]!=(20 if args.profile=="default" else 60):raise ValueError("Limite divergente do perfil")
    if args.require_constrained:
        r=initial["resources"];quota,period=(int(v) for v in r["cpu_max"].split())
        if r["memory_max"]!=384*1024*1024 or Fraction(quota,period)!=Fraction(1,2):
            raise ValueError("Limites de cgroup diferentes de 0,5 vCPU e 384 MiB")
    if initial["cache"]["entries"]!=0 or initial["limiter_clients"]!=0:raise ValueError("Iniciar com contêiner novo")
    metadata={k:v for k,v in index.items() if k not in ("federal","historical","states")}
    print("LOAD_CONTEXT "+json.dumps({"profile":args.profile,"fixture":metadata,"model":scenarios(),
              "edge_model":monthly_scenario(1_000_000,edge_hit=Fraction(4,5)),
              "slo":{"success_pct":SLO_SUCCESS_PCT,"p95_ms":SLO_P95_MS},"short_local":args.short_local,
              "initial_resources":initial["resources"]},separators=(",",":")),flush=True)
    probes=make_probes(index)
    cold=run_phase(host,port,args.profile,"cold_distinct",probes,12)
    warm=run_phase(host,port,args.profile,"warm_same_keys",probes,12)
    if not (cold["success"]==24 and warm["success"]==24 and cold["cache"]["misses"]==24 and warm["cache"]["hits"]==24):
        raise RuntimeError("Prova fria/quente não mediu as mesmas 24 chaves")
    phases=[cold,warm]
    plan=[("100k_peak",4,30),("500k_peak",20,45),("1m_peak",39,45),("1m_80pct_edge_model",8,30),("sustained_20rps",20,120)] if args.profile=="default" else [("1m_extended_origin",39,45)]
    for number,(name,rate,seconds) in enumerate(plan):
        if args.short_local:seconds=3
        # Volta à carga de referência entre fases; não invalida cache analítico.
        if number:sleep(7 if not args.short_local else 1)
        requests=make_workload(index,rate*seconds,seed=20261225+number)
        phases.append(run_phase(host,port,args.profile,name,requests,rate))
    if args.profile=="default" and not args.short_local:
        sleep(7)
        status=RequestSpec("/api/v1/status","status")
        phases.append(run_phase(host,port,args.profile,"single_client_limit",[status]*90,20,single_client="198.51.100.250"))
        phases.append(run_phase(host,port,args.profile,"other_client_available",[status],1,single_client="198.51.100.251"))
        if not phases[-2]["status_counts"].get("429") or phases[-1]["success"]!=1:
            raise RuntimeError("Simulação de clientes distintos não demonstrou isolamento da cota individual")
        overload=next(p for p in phases if p["name"]=="1m_peak")
        if not overload["status_counts"].get("429"):raise RuntimeError("Pico acima da cota global não demonstrou 429")
    if any(p["status_counts"].get("contract_error") or p["resources"].get("oom_kills",0) for p in phases):
        raise RuntimeError("Falha de contrato ou OOM na homologação")
    if not args.short_local and args.profile=="default" and not phases[2]["slo_qualified"]:
        raise RuntimeError("Falha do cenário básico de 100 mil visitas no SLO de engenharia")
    final={"profile":args.profile,"synthetic":True,"short_local":args.short_local,
           "slo_qualification":{p["name"]:p["slo_qualified"] for p in phases},"total_scheduled":sum(p["scheduled"] for p in phases),
           "measurement_valid":True,"no_production_deployment":True}
    print("LOAD_SUMMARY "+json.dumps(final,separators=(",",":")),flush=True)
    return 0


if __name__=="__main__":
    raise SystemExit(main())
