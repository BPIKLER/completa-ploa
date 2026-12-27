"""Recover only byte-identical fiscal originals and publish an immutable receipt.
AGPL-3.0-only. Missing or changed sources are recorded, never substituted.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile, ZIP_DEFLATED
from ploa.fiscal_snapshot import rtn

def sources(d):
    for y in ("2026","2027"):
        yield f"vol{y[2:]}.pdf",d["proposals"][y]["source"]
    yield "rtn.xlsx",d["rtn"]["source"]
    yield "debt.csv",d["debt"]["source"]
    for key in ("central","macroDebt"):
        for s in d[key]["sources"]:
            yield f"bcb-{s['series']}.json",s
    for uf,s in d["states"].items():
        yield f"{uf}-rreo.json",s["sources"]["fiscal"]
        yield f"{uf}-rgf.json",s["sources"]["debt"]

def recover(name,source,cache):
    path=cache/name
    receipt={**source,"filename":name,"checked_at":datetime.now(timezone.utc).isoformat()}
    try:
        with urlopen(Request(source["url"],headers={"User-Agent":"Completa-PLOA evidence recovery","Accept-Encoding":"identity"}),timeout=20) as response:
            raw=response.read(source["bytes"]+1)
        if len(raw)!=source["bytes"] or hashlib.sha256(raw).hexdigest()!=source["sha256"]:
            return {**receipt,"status":"changed_or_incomplete"}
        path.write_bytes(raw)
        return {**receipt,"status":"verified"}
    except Exception as e:
        return {**receipt,"status":"unavailable","reason":type(e).__name__}

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--snapshot",type=Path,required=True)
    ap.add_argument("--cache",type=Path,required=True)
    ap.add_argument("--output",type=Path,required=True)
    a=ap.parse_args()
    a.cache.mkdir(parents=True,exist_ok=True);a.output.mkdir(parents=True,exist_ok=True)
    d=json.loads(a.snapshot.read_text())
    with ThreadPoolExecutor(max_workers=6) as pool:
        receipts=list(pool.map(lambda item:recover(*item,a.cache),sources(d)))
    # Original previously published values are immutable. Add only verified rows.
    verified={r["filename"] for r in receipts if r["status"]=="verified"}
    receipt={"snapshot_date":d["date"],"generated_at":datetime.now(timezone.utc).isoformat(),"sources":receipts,"rtn_extended":False}
    if "rtn.xlsx" in verified:
        try:
            full=rtn(a.cache)
            assert all(all(full["months"][m][k]==v for k,v in row.items()) for m,row in d["rtn"]["months"].items())
            d["rtn"]["months"]=full["months"]
            receipt["rtn_extended"]=True
        except (AssertionError,KeyError,ValueError):
            receipt["rtn_extension_note"]="Não foi possível reproduzir todos os valores da captura anterior."
    (a.output/"fiscal.json").write_text(json.dumps(d,ensure_ascii=False,separators=(",",":"))+"\n")
    (a.output/"fiscal-evidence.json").write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+"\n")
    with ZipFile(a.output/"fiscal-originais.zip","w",compression=ZIP_DEFLATED,compresslevel=6) as z:
        z.write(a.output/"fiscal-evidence.json","receipts.json")
        for name in sorted(verified):z.write(a.cache/name,"originais/"+name)
    print(f"Fiscais: {len(verified)}/{len(receipts)} originais recuperados por SHA-256; RTN ampliado: {receipt['rtn_extended']}")
if __name__=="__main__":main()
