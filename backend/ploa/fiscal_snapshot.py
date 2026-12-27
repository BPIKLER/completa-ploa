"""Build the static fiscal snapshot from archived official files (AGPL-3.0-only).

Usage: python -m ploa.fiscal_snapshot --cache DIR --catalog ZIP --output FILE --captured-at 2026-12-26
The input directory must contain vol26.pdf, vol27.pdf, rtn.xlsx, debt.csv,
bcb-{4573,4606,4639,13761,13762,4478,4513}.json, and {UF}-{rreo,rgf}.json. See source URLs in output.
No live network calls in this command. Missing accounts remain null.
"""
import argparse, csv, hashlib, json, re, subprocess, zipfile
from collections import defaultdict
from decimal import Decimal as D, ROUND_HALF_UP
from pathlib import Path
from urllib.parse import urlencode
from datetime import datetime

STATES=dict(RO=11, AC=12, AM=13, RR=14, PA=15, AP=16, TO=17, MA=21, PI=22, CE=23,RN=24, PB=25, PE=26, AL=27, SE=28, BA=29, MG=31, ES=32, RJ=33, SP=35,PR=41, SC=42, RS=43, MS=50, MT=51, GO=52, DF=53)
PDFS={2026:"https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2026/ploa/volume1ploa2026.pdf/@@display-file/file",2027:"https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2027/volume1finalrev1ploa2027_momento5000_siopproducao202608281858.pdf/@@display-file/file"}
PDF_SHA={2026:"8dc7cf530f067be912bc16bca318c9aec82e0366619ef7973fa6b19e8bf953e2",2027:"bf40c4fa30cb2ea404469ae2a5458ff55b28b20cf0f7b55f7810bed411883bb4"}
RTN="https://www.tesourotransparente.gov.br/ckan/dataset/ab56485b-9c40-4efb-8563-9ce3e1973c4b/resource/527ccdb1-3059-42f3-bf23-b5e3ab4c6dc6/download/seriehistoricaout26.xlsx"
DEBT="https://www.tesourotransparente.gov.br/ckan/dataset/0998f610-bc25-4ce3-b32c-a873447500c2/resource/1be815eb-cde3-4e35-a985-cd8042856b5f/download/estoquedpf.csv"
def bcb_url(i):return f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{i}/dados?formato=json&dataInicial=01/01/2025&dataFinal=31/10/2026"
def meta(raw,url,**kw):return dict(url=url,sha256=hashlib.sha256(raw).hexdigest(),bytes=len(raw),**kw)
def money(n):return None if n is None else str(D(n).quantize(D(".01"),rounding=ROUND_HALF_UP))
def br(s):return D(s.replace(".","").replace(",","."))
def values(obj):return {k:money(v) for k,v in obj.items()}
def read(raw):return json.loads(raw,parse_float=D)
def reconcile(a,b,tol=D(".01")):
    if a is None or b is None:return None
    return abs(a-b)<=tol
REVENUE={
 "total":"ReceitasExcetoIntraOrcamentarias","current":"ReceitasCorrentes","tax":"ReceitaTributaria","taxes":"Impostos","fees":"Taxas","improvement":"ContribuicaoDeMelhoria","contrib":"ReceitaDeContribuicoes","patrimonial":"ReceitaPatrimonial","agro":"ReceitaAgropecuaria","industrial":"ReceitaIndustrial","services":"ReceitaDeServicos","transfers":"TransferenciasCorrentes","other":"OutrasReceitasCorrentes","capital":"ReceitasDeCapital","credit":"ReceitasDeOperacoesDeCredito","sales":"AlienacaoDeBens","loans":"AmortizacoesDeEmprestimos","capitalTransfers":"TransferenciasDeCapital","capitalOther":"OutrasReceitasDeCapital"}
CURRENT=["tax","contrib","patrimonial","agro","industrial","services","transfers","other"]
CAPITAL=["credit","sales","loans","capitalTransfers","capitalOther"]
FISCAL={"primary":"ResultadoPrimarioSemRPPSAcimaDaLinha","nominal":"ResultadoNominalAcimaDaLinhaSemRPPS","primaryRPPS":"ResultadoPrimarioComRPPSAcimaDaLinha","nominalBelow":"ResultadoNominalAbaixoDaLinhaSemRPPSAjustado"}
DEBTS={"gross":"DividaConsolidada","deductions":"DeducoesDaDividaConsolidada","net":"DividaConsolidadaLiquida","rcl":"ReceitaCorrenteLiquidaAjustadaParaCalculoDosLimitesDeEndividamento","ratio":"PercentualDaDCLSobreARCL","limit":"LimiteDefinidoPorResolucaoDoSenadoFederal"}
REV_PREFIX=dict(zip(["current",*CURRENT,"capital",*CAPITAL,"subtotal","refinancing","total"],["1. RECEITAS CORRENTES","Impostos, Taxas e Contribuições de Melhoria","Contribuições (1)","Receita Patrimonial","Receita Agropecuária","Receita Industrial","Receita de Serviços","Transferências Correntes","Outras Receitas Correntes","2. RECEITAS DE CAPITAL","Operações de Crédito","Alienação de Bens","Amortização de Empréstimos","Transferências de Capital","Outras Receitas de Capital","SUBTOTAL (1+2)","3. REFINANCIAMENTO DA DÍVIDA PÚBLICA FEDERAL","TOTAL (1+2+3)"]))
FISC_PREFIX={"grossRevenue":"I. RECEITA TOTAL","netRevenue":"III. RECEITA LÍQUIDA","primaryExpense":"IV. DESPESAS","primary":"V. PRIMÁRIO GOVERNO CENTRAL","primaryBelow":"VII. PRIMÁRIO ABAIXO DA LINHA","target":"VIII. META OFS","compensation":"IX.","adjusted":"X. RESULTADO PRIMÁRIO APÓS COMPENSAÇÃO","interest":"XII. JUROS NOMINAIS POR COMPETÊNCIA","nominal":"XIII. RESULTADO NOMINAL","financialExpense":"XV. DESPESAS FINANCEIRAS","budgetInterest":"XV.1. Juros e Encargos","amortization":"XV.2. Amortização"}
TAX_LABELS={"import":"Imposto de Importação","ipi":"IPI","ir":"Imposto sobre a Renda","iof":"IOF","selective":"Imposto Seletivo","cbs":"CBS","cofins":"COFINS","pis":"PIS/PASEP","csll":"CSLL","cide":"CIDE - Combustíveis","otherRfb":"Outras Administradas pela RFB"}
RTN_ROWS={"grossRevenue":6,"rfb":7,"import":8,"ipi":9,"ir":10,"iof":11,"cofins":12,"pis":13,"csll":14,"cide":16,"otherRfb":17,"incentives":18,"rgps":19,"otherRevenue":20,"concessions":21,"dividends":22,"server":23,"resources":24,"own":25,"education":26,"fgts":27,"otherNonRfb":28,"transfers":29,"netRevenue":38,"primaryExpense":39,"primary":66}
def line(page,prefix):
    found=[l.strip() for l in page.splitlines() if l.strip().startswith(prefix) and re.search(r"\d",l)]
    if len(found)!=1:raise ValueError((prefix,found))
    return found[0]
def proposals(cache):
    result={}
    for year,url in PDFS.items():
        path=cache/f"vol{year%100}.pdf"; raw=path.read_bytes()
        assert hashlib.sha256(raw).hexdigest()==PDF_SHA[year],year
        pages=subprocess.check_output(["pdftotext","-layout",str(path),"-"],text=True).split("\f")
        rp=[(i+1,p) for i,p in enumerate(pages) if "POR CATEGORIA ECONÔMICA E ORIGEM" in p and "3. REFINANCIAMENTO DA DÍVIDA PÚBLICA FEDERAL" in p]
        assert len(rp)==1
        fp=[(i+1,p) for i,p in enumerate(pages) if "XIII. RESULTADO NOMINAL DO GOVERNO CENTRAL" in p and "V. PRIMÁRIO GOVERNO CENTRAL" in p]
        assert len(fp)==1
        rn,r=rp[0]; fn,f=fp[0]
        rev={k:br(re.findall(r"\d[\d.]*",line(r,p))[-1]) for k,p in REV_PREFIX.items()}
        assert sum(rev[k] for k in CURRENT)==rev["current"]
        assert sum(rev[k] for k in CAPITAL)==rev["capital"]
        assert rev["current"]+rev["capital"]==rev["subtotal"] and rev["subtotal"]+rev["refinancing"]==rev["total"]
        def fiscal_line(l):
            nums=re.findall(r"-?\d[\d.]*,\d+",l)
            return br(nums[-2])*1000000,br(nums[-1])
        fiscal={k:fiscal_line(line(f,p))[0] for k,p in FISC_PREFIX.items()}
        assert reconcile(fiscal["primaryBelow"]+fiscal["interest"],fiscal["nominal"],D("100000"))
        tax={}
        for k,label in TAX_LABELS.items():
            matched=[l for l in f.splitlines() if re.match(r"\s*I\.1\.\d+\.\s+"+re.escape(label)+r"\s{2,}",l)]
            tax[k]=fiscal_line(matched[0])[0] if len(matched)==1 else None
        result[str(year)]={"revenue":values(rev),"fiscal":values(fiscal),"tax":values(tax),"source":meta(raw,url,revenue_page=rn,fiscal_page=fn)}
    return result
def rtn(cache):
    import openpyxl
    p=cache/"rtn.xlsx"; raw=p.read_bytes()
    rows=list(openpyxl.load_workbook(p,read_only=True,data_only=True)["1.1"].values)
    out={}
    for i,d in enumerate(rows[4]):
        if not isinstance(d,datetime) or d.year not in (2025,2026) or (d.year==2026 and d.month>10):continue
        row={k:D(str(rows[n-1][i]))*1000000 if rows[n-1][i] is not None else None for k,n in RTN_ROWS.items()}
        assert reconcile(row["netRevenue"]-row["primaryExpense"],row["primary"],D("1"))
        out[d.strftime("%Y-%m")]=values(row)
    assert len(out)==22
    return dict(months=out,source=meta(raw,RTN,sheet="1.1"))
def central(cache):
    out={}; sources=[]
    for i,k in [(4573,"nominal"),(4606,"interest"),(4639,"primary")]:
        raw=(cache/f"bcb-{i}.json").read_bytes(); data=read(raw);assert len(data)==22
        for r in data:
            month=datetime.strptime(r["data"],"%d/%m/%Y").strftime("%Y-%m")
            # SGS NFSP: positive financing need (deficit). Present all balances
            # and interest expense in the same sign convention as PLOA.
            out.setdefault(month,{})[k]=money(-D(r["valor"])*1000000)
        sources.append(meta(raw,bcb_url(i),series=i))
    for r in out.values():assert reconcile(D(r["primary"])+D(r["interest"]),D(r["nominal"]),D("10000"))
    return dict(months=out,sources=sources)
def macro_debt(cache):
    out={}; sources=[]
    for i,k,scale in [(13761,"dbgg",1000000),(13762,"dbggGDP",1),(4478,"dlsp",1000000),(4513,"dlspGDP",1)]:
        raw=(cache/f"bcb-{i}.json").read_bytes(); data=read(raw);assert len(data)==22
        for r in data:
            month=datetime.strptime(r["data"],"%d/%m/%Y").strftime("%Y-%m")
            out.setdefault(month,{})[k]=money(D(r["valor"])*scale)
        sources.append(meta(raw,bcb_url(i),series=i))
    return dict(months=out,sources=sources)
def debt(cache):
    p=cache/"debt.csv"; groups=defaultdict(lambda:defaultdict(D))
    with p.open(encoding="utf-8-sig") as f:
        for r in csv.DictReader(f,delimiter=";"):
            month=datetime.strptime(r["Mes do Estoque"],"%m/%Y").strftime("%Y-%m")
            if month[:4] not in ("2025","2026") or r["Classe da Carteira"]!="Mercado":continue
            typ={"Dívida Interna":"internal","Dívida Externa":"external"}[r["Tipo de Divida"]]
            groups[month][typ]+=br(r["Valor do Estoque"])
    assert len(groups)>=22
    return dict(months={m:values(dict(**g,total=g["internal"]+g["external"])) for m,g in sorted(groups.items())},source=meta(p.read_bytes(),DEBT))
def state_url(uf,kind):
    p=dict(an_exercicio=2026,nr_periodo=5 if kind=="rreo" else 2,co_tipo_demonstrativo=kind.upper(),co_esfera="E",id_ente=STATES[uf],no_anexo="RREO-Anexo 06" if kind=="rreo" else "RGF-Anexo 02",offset=0,limit=5000)
    if kind=="rgf":p.update(co_poder="E",in_periodicidade="Q")
    return "https://apidatalake.tesouro.gov.br/ords/siconfi/tt/"+kind+"?"+urlencode(p)
def cells(raw,uf,period,annex):
    d=read(raw);assert not d["hasMore"] and len(d["items"])==d["count"] and d["items"]
    assert all(r["uf"]==uf and r["exercicio"]==2026 and r["periodo"]==period and r["anexo"]==annex for r in d["items"])
    def get(code,col):
        a=[r["valor"] for r in d["items"] if r["cod_conta"]==code and r["coluna"]==col and r["rotulo"]=="Padrão"]
        assert len(a)<=1,(uf,code,col)
        return D(a[0]) if a and a[0] is not None else None
    return get
def state_data(cache,catalog,approved):
    out={}
    audit=json.loads(approved.read_text())
    with zipfile.ZipFile(catalog) as z:
        for uf in sorted(STATES):
            a=next(a for a in audit["results"] if a.get("uf")==uf and a.get("annex")=="RREO-Anexo 01")
            capture=a["captures"][0]
            suffix=a["version"]+"/"+capture["filename"]
            path=next((prefix+suffix for prefix in ("catalog/","originais/") if prefix+suffix in z.namelist()),None)
            if path is None:raise ValueError(f"Captura não encontrada: {suffix}")
            raw=z.read(path)
            assert hashlib.sha256(raw).hexdigest()==capture["sha256"]
            get=cells(raw,uf,5,"RREO-Anexo 01")
            rev={k:{label:money(get(code,col)) for label,col in [("initial","PREVISÃO INICIAL"),("updated","PREVISÃO ATUALIZADA (a)"),("actual","Até o Bimestre (c)")]} for k,code in REVENUE.items()}
            sources={"revenue":meta(raw,capture["url"],rows=a["row_count"])}
            r=(cache/f"{uf}-rreo.json").read_bytes();g=cells(r,uf,5,"RREO-Anexo 06")
            f={k:g(code,"VALOR") for k,code in FISCAL.items()}
            sources["fiscal"]=meta(r,state_url(uf,"rreo"),rows=len(read(r)["items"]))
            r=(cache/f"{uf}-rgf.json").read_bytes();g=cells(r,uf,2,"RGF-Anexo 02")
            debts={}
            quality={}
            for label,col in [("2025-12","SALDO DO EXERCÍCIO ANTERIOR"),("2026-04","Até o 1º Quadrimestre"),("2026-08","Até o 2º Quadrimestre")]:
                v={k:g(code,col) for k,code in DEBTS.items()}
                quality[label]=reconcile(v["gross"]-v["deductions"] if None not in (v["gross"],v["deductions"]) else None,v["net"])
                debts[label]=values(v)
            sources["debt"]=meta(r,state_url(uf,"rgf"),rows=len(read(r)["items"]))
            out[uf]=dict(revenue=rev,fiscal=values(f),debt=debts,debtReconciled=quality,sources=sources)
    return out
def main():
    p=argparse.ArgumentParser();p.add_argument("--cache",type=Path,required=True);p.add_argument("--catalog",type=Path,required=True);p.add_argument("--output",type=Path,required=True);p.add_argument("--captured-at",required=True,help="Data ISO da fotografia dos arquivos originais");p.add_argument("--approved",type=Path,default=Path("docs/audits/classifications-2026-b5.json"))
    a=p.parse_args();result=dict(schema=1,date=datetime.fromisoformat(a.captured_at).date().isoformat(),proposals=proposals(a.cache),rtn=rtn(a.cache),central=central(a.cache),debt=debt(a.cache),macroDebt=macro_debt(a.cache),states=state_data(a.cache,a.catalog,a.approved))
    a.output.write_text(json.dumps(result,ensure_ascii=False,separators=(",",":"))+"\n")
    print("Fiscal snapshot:",a.output.stat().st_size,"bytes;",len(result["states"]),"UFs;",len(result["debt"]["months"]),"DPF months")
if __name__=="__main__":main()
