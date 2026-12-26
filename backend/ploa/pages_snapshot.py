"""Static public snapshot: explicit audited allowlist, same domain engine as API.
Only captures with exactly the approved content hashes can be published.
"""
import argparse
import gzip
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

from ploa.adapters.analytics.catalog import Catalog, verify_indicator_projection, verify_state_function_report
from ploa.adapters.analytics.engine import AnalyticsEngine
from ploa.adapters.analytics.publications import PublicationRegistry
from ploa.adapters.sources.contracts import STAGE_COLUMNS
from ploa.adapters.sources.siconfi import STATES
from ploa.application.state_comparison import StateComparison
from ploa.domain.classifications import DIMENSIONS, LABELS
from ploa.review_inventory import versions_from_report

AUDIT_REF = "https://github.com/BPIKLER/completa-ploa/blob/0e2c6c61f1fc012c390b298a36b93c8e245a5063/docs/audits/classifications-2026-b5.json"
LICENSES = """Completa/PLOA — dados oficiais, fotografia de 26/12/2026.
Software: AGPL-3.0 — https://github.com/BPIKLER/completa-ploa
SIOP (Secretaria de Orçamento Federal / Ministério do Planejamento e Orçamento):
https://www.gov.br/orcamentofederal/pt-br/central-de-dados-e-paineis/dados-abertos-doorcamento-federal
Dados abertos disponibilizados para consulta, compartilhamento e reutilização.
SICONFI/RREO (Secretaria do Tesouro Nacional), base e derivações sob ODbL 1.0:
https://www.tesourotransparente.gov.br/ckan/dataset/api-rreo-entes
https://opendatacommons.org/licenses/odbl/1-0/
Atribuição: Secretaria do Tesouro Nacional / SICONFI, RREO 2026, 5º bimestre.
A base estadual derivada e as capturas originais estão disponíveis sem restrições adicionais;
o ZIP contém as capturas e as projeções JSON estaduais. A licença dos dados é distinta da do software.
Aplicação independente, não é publicação oficial do governo. Ausência de dados não significa zero.
"""

def signature(entry):
    # Timestamps are capture metadata, not part of the approved source content.
    return (entry["version"], entry["publication"], entry["row_count"], entry.get("annex"),
            [(c["url"], c["filename"], c["bytes"], c["sha256"]) for c in entry["captures"]])

def verify_allowlist(report, approved):
    if (report.get("year"),report.get("period")) != (2026,5) or (approved.get("year"),approved.get("period")) != (2026,5):
        raise ValueError("Recorte diferente da auditoria autorizada")
    actual, expected = report["results"],approved["results"]
    if len(actual)!=55 or len(expected)!=55 or any(r.get("status")!="candidate" for r in actual+expected):
        raise ValueError("Inventário incompleto: nenhuma publicação")
    if sorted(map(signature,actual),key=lambda s:s[0]) != sorted(map(signature,expected),key=lambda s:s[0]):
        raise ValueError("Fonte mudou desde a revisão: requer nova revisão explícita antes de publicar")

def write_json(path, data, *, compressed=False):
    path.parent.mkdir(parents=True,exist_ok=True)
    body=json.dumps(data,ensure_ascii=False,separators=(",",":")).encode()
    if compressed:
        path.write_bytes(gzip.compress(body,mtime=0))
    else:
        path.write_bytes(body)

def annotated(value, pub):
    return {**value,"status":"published","synthetic":False,"published_at":pub["published_at"],
            "provenance":"snapshot/publications/"+pub["version"]}

def build(root, report, approved, output, verification=None):
    verify_allowlist(report,approved)
    catalog=Catalog(root,create=False)
    versions=versions_from_report(catalog,report)
    registry=PublicationRegistry(catalog)
    # Public activation is limited to the exact previously audited, owner-authorized snapshot.
    # Recheck all evidence and projections before any registry writes.
    for version in versions:
        checked=catalog.load(version,verify=True)
        verify_indicator_projection(checked)
        verify_state_function_report(checked)
    for version in versions:
        registry.approve(version,reviewer="Completa/PLOA — revisão por lista auditada",
                         review_reference=AUDIT_REF,
                         reason="Autorização do proprietário em 26/12/2026; 55 versões e hashes conferidos, publicação estática.")
        registry.activate(version)
    engine=AnalyticsEngine(catalog)
    comparison=StateComparison(registry,engine)
    from ploa.adapters.http_models import PublicationList
    pubs=PublicationList.model_validate(registry.list(limit=200,offset=0)).model_dump(mode="json")
    assert pubs["total"]==55 and all(p["active"] and not p["synthetic"] for p in pubs["items"])
    output.mkdir(parents=True,exist_ok=True)
    (output/"LICENSES.txt").write_text(LICENSES,encoding="utf-8")
    write_json(output/"status.json",registry.status())
    write_json(output/"publications.json",pubs["items"])
    write_json(output/"coverage.json",registry.state_coverage(2026,5))
    write_json(output/"comparison.json",comparison.comparison(2026,5))
    federal=next(p for p in pubs["items"] if p["source"]=="SIOP")
    v=federal["version"]
    ver=catalog.load(v,verify=True)
    # Encode dimensions as dictionaries of (code, original description); retain ambiguity.
    dicts=[[] for _ in DIMENSIONS]
    indices=[{} for _ in DIMENSIONS]
    rows=[]
    with engine._connection(ver.path) as con:
        names={x[0] for x in con.execute("DESCRIBE SELECT * FROM read_parquet(?)",[str(ver.path)]).fetchall()}
        columns=[field for col in DIMENSIONS.values() for field in (col+"_codigo",col+"_descricao" if col+"_descricao" in names else "NULL")]
        columns+=list(STAGE_COLUMNS.values())
        source=con.execute("SELECT "+",".join(columns)+" FROM read_parquet(?)",[str(ver.path)]).fetchall()
    totals=[0]*len(STAGE_COLUMNS); complete=[True]*len(STAGE_COLUMNS)
    for row in source:
        encoded=[]
        for i in range(len(DIMENSIONS)):
            key=(row[2*i],row[2*i+1])
            if key not in indices[i]:
                indices[i][key]=len(dicts[i]);dicts[i].append(key)
            encoded.append(indices[i][key])
        for j,value in enumerate(row[2*len(DIMENSIONS):]):
            if value is None:
                complete[j]=False;encoded.append(None)
            else:
                cents=int(value*100)
                if value*100!=cents:raise ValueError("Valor não representável em centavos")
                totals[j]+=cents;encoded.append(str(cents))
        rows.append(encoded)
    baseline=ver.manifest["amounts_brl"]
    from decimal import Decimal
    assert len(rows)==ver.manifest["row_count"]
    assert all((Decimal(totals[j])/100 if complete[j] else None)==(Decimal(baseline[s]) if baseline[s] is not None else None) for j,s in enumerate(STAGE_COLUMNS))
    overview=annotated(engine.siop(v),federal)
    write_json(output/"federal.json.gz",{
        "identity":{k:overview[k] for k in ("status","version","publication","scope","synthetic","published_at","provenance")},
        "dimensions":list(DIMENSIONS),"stages":list(STAGE_COLUMNS),"dictionaries":dicts,"labels":LABELS,"rows":rows,
    },compressed=True)
    for uf in sorted(STATES):
        entries=[p for p in pubs["items"] if p["publication"]["jurisdiction"]=="BR-"+uf]
        a1=next(p for p in entries if p["annex"]=="RREO-Anexo 01")
        a2=next(p for p in entries if p["annex"]=="RREO-Anexo 02")
        cells=[]
        for offset in range(0,a1["row_count"],200):
            result=engine.rreo(a1["version"],limit=200,offset=offset)
            cells.extend(result["cells"])
        assert len(cells)==a1["row_count"]
        result=annotated(engine.rreo(a1["version"],limit=1),a1)
        result["cells"]=cells;result["limit"]=len(cells);result["offset"]=0
        write_json(output/"states"/(uf+".json"),{
            "cells":result,"functions":annotated(engine.state_functions(a2["version"]),a2),
            "nature":annotated(engine.state_nature(a1["version"]),a1)})
    # Downloadable attribution/derived database and original evidence, not private runtime registry.
    with ZipFile(output/"fontes-2026.zip","w",compression=ZIP_DEFLATED,compresslevel=6) as zipf:
        zipf.writestr("LICENSES.txt",LICENSES)
        zipf.writestr("audit.json",json.dumps(report,ensure_ascii=False,indent=2))
        for version in versions:
            manifest=catalog.load(version,verify=True).manifest
            for capture in manifest["captures"]:
                zipf.write(Path(root)/version/capture["filename"],"originais/"+version+"/"+capture["filename"])
        for path in sorted((output/"states").glob("*.json")):
            zipf.write(path,"derivados-estaduais/"+path.name)
        for name in ("comparison.json","coverage.json","publications.json"):
            zipf.write(output/name,"derivados-estaduais/"+name)
    if verification is not None:
        from ploa.adapters.analytics.classifications import explore, search_options
        cases=[]
        for filters,group,stage,offset in [({}, "function", "paid", 0), ({"function":"10"}, "subfunction","paid",0),
                                           ({"function":"10","nature":"3"}, "agency","authorized",0),
                                           ({}, "action","committed",25),({"function":"99","nature":"1"},"program","paid",0)]:
            expected=annotated(explore(engine,v,filters=filters,group_by=group,stage=stage,limit=25,offset=offset),federal)
            cases.append({"kind":"explore","params":{**filters,"group_by":group,"stage":stage,"limit":"25","offset":str(offset)},"expected":expected})
        cases.append({"kind":"options","params":{"function":"10","dimension":"subfunction","term":"atenção"},
                      "expected":search_options(engine,v,dimension="subfunction",term="atenção",filters={"function":"10"})})
        write_json(verification,cases)
    print("Snapshot estático verificado:",len(versions),"versões,",sum(p.stat().st_size for p in output.rglob("*") if p.is_file()),"bytes")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for key in ("root","report","approved","output"):p.add_argument("--"+key,type=Path,required=True)
    p.add_argument("--verification",type=Path)
    args=p.parse_args()
    build(args.root,json.loads(args.report.read_text()),json.loads(args.approved.read_text()),args.output,args.verification)

if __name__=="__main__":main()
