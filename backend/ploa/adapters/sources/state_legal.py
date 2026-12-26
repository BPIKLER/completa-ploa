"""Piloto documental PR 2026: anteprojeto original e lei em fonte oficial.

URLs fechadas; apenas operador/CI. Sem OCR, inferência ou reparo de números.
"""
from dataclasses import asdict
from html.parser import HTMLParser
from pathlib import Path
import re
import resource
import subprocess
import tempfile
import unicodedata

from ploa.adapters.sources.common import Fetch, SourceError, capture, get_bytes
from ploa.domain.budget import Publication
from ploa.domain.state_legal import Amounts, LegalBudget

PR_2026={
    "PLOA":{"url":"https://storage2.assembleia.pr.leg.br/file/public-media/ordem_dia/pu3hbEoJmSPVg4cte3czybg0IIGiSI8F.pdf",
            "limit":64*1024*1024,"format":"pdf","locator":"PDF, páginas 22–24, artigos 1–3"},
    "LOA":{"url":"https://www.legislacao.pr.gov.br/legislacao/listarAtosAno.do?action=exibir&codAto=380707&codItemAto=2413568",
           "limit":2*1024*1024,"format":"html","locator":"Lei 22.952, 17/12/2025, artigos 1–3"},
}
MAX_TEXT=512*1024
BRL=r"(?:0|[1-9][0-9]{0,2}(?:\.[0-9]{3}){0,6}),[0-9]{2}"


def _normalize(text):
    return re.sub(r"\s+"," ",unicodedata.normalize("NFC",text).replace("\u00ad","").replace("\u200b","")).strip()


def _unique(pattern, text):
    matches=re.findall(pattern,text,flags=re.I)
    if len(matches)!=1:
        raise SourceError("Âncora documental ausente ou ambígua")
    return matches[0]


def _brl(value):
    if not re.fullmatch(BRL,value):
        raise SourceError("Valor documental não está em reais e centavos")
    return int(value.replace(".","").replace(",",""))


def parse_pr_document(text: str, stage: str) -> LegalBudget:
    if stage not in PR_2026 or not isinstance(text,str) or not text or len(text)>MAX_TEXT:
        raise SourceError("Documento ou etapa inválida")
    text=_normalize(text)
    identity=r"ANTEPROJETO DE LEI" if stage=="PLOA" else r"Lei\s+22\.952\s*-\s*17\s+de\s+dezembro\s+de\s+2025"
    # A identidade precisa anteceder o artigo inicial, não ser mera menção posterior.
    starts=list(re.finditer(r"\bArt\.\s*1[º°]\s+",text,flags=re.I))
    if len(starts)!=1 or not re.search(identity,text[:starts[0].start()],re.I):
        raise SourceError("Identidade do anteprojeto ou da lei não confirmada")
    art1=_unique(r"\bArt\.\s*1[º°]\s+(.+?)\bArt\.\s*2[º°]\s+",text)
    art2=_unique(r"\bArt\.\s*2[º°]\s+(.+?)\bArt\.\s*3[º°]\s+",text)
    art3=_unique(r"\bArt\.\s*3[º°]\s+(.+?)(?=\bArt\.\s*4[º°]\s+|$)",text)
    headline=_unique(r"Esta Lei estima a receita e fixa a despesa para o exercício financeiro de 2026, no valor de R\$\s*("+BRL+r")\s*\(",art1)
    # Bounded article and explicit table headings, no sum of arbitrary lines.
    table=_unique(r"Demonstrativo da Receita e Despesa\s*\(?R\$\s*1,00\)?\s*Orçamento\s+Receita\s+Despesa\s+Superávit\s*/\s*Déficit\s+(.+?)§\s*2[º°]",art1)
    def row(label):
        a,b=_unique(r"(?<!\w)"+label+r"\s+("+BRL+r")\s+("+BRL+r")(?=\s|$)",table)
        return Amounts(_brl(a),_brl(b))
    fiscal=row("Orçamento Fiscal")
    rpps=row("Orçamento do RPPS")
    investment=row("Orçamento de Investimento")
    total=row("Total")
    revenue=_brl(_unique(r"A Receita Orçamentária Total dos Orçamentos Fiscal e do Regime Próprio de Previdência Social\s*[-–]\s*RPPS,?\s+é estimada em R\$\s*("+BRL+r")",art2))
    expense=_brl(_unique(r"A Despesa Orçamentária Total dos Orçamentos Fiscal e do Regime Próprio de Previdência Social\s*[-–]\s*RPPS\s+é fixada em R\$\s*("+BRL+r")",art3))
    if total!=Amounts(_brl(headline),_brl(headline)):
        raise SourceError("Total da tabela diverge do artigo 1")
    try:
        return LegalBudget("PR",2026,stage,{"fiscal":fiscal,"rpps":rpps,"investment":investment,
                          "fiscal_rpps":Amounts(revenue,expense),"consolidated":total})
    except ValueError as exc:
        raise SourceError("Valores legais não reconciliados") from exc


class _Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts=[]
        self.hidden=0
    def handle_starttag(self,tag,attrs):
        if tag in ("script","style"):self.hidden+=1
        elif not self.hidden:self.parts.append(" ")
    def handle_endtag(self,tag):
        if tag in ("script","style") and self.hidden:self.hidden-=1
        elif not self.hidden:self.parts.append(" ")
    def handle_data(self,data):
        if not self.hidden:self.parts.append(data)


def extract_html_text(raw):
    try:
        # Portal histórico pode utilizar UTF-8 ou ISO-8859-1.
        declared=re.search(br"charset\s*=\s*[\"']?([\w-]+)",raw[:8192],re.I)
        charset=declared.group(1).decode("ascii").lower() if declared else "utf-8"
        if charset not in ("utf-8","utf8","iso-8859-1","windows-1252","latin1"):
            raise SourceError("Codificação HTML não homologada")
        try:text=raw.decode(charset)
        except UnicodeDecodeError:
            if declared:raise
            text=raw.decode("cp1252")
        p=_Text();p.feed(text);p.close()
        return "".join(p.parts)
    except (UnicodeError,ValueError) as exc:
        raise SourceError("HTML legal inválido") from exc


def _pdf_limits():
    # Processo de operador, fora da API. Limita CPU, memória e material gerado.
    resource.setrlimit(resource.RLIMIT_CPU,(20,20))
    resource.setrlimit(resource.RLIMIT_AS,(512*1024*1024,512*1024*1024))
    resource.setrlimit(resource.RLIMIT_FSIZE,(MAX_TEXT,MAX_TEXT))


def extract_pdf_text(raw):
    if not isinstance(raw,bytes) or not raw.startswith(b"%PDF-") or len(raw)>PR_2026["PLOA"]["limit"]:
        raise SourceError("Original não é PDF ou excede limite")
    try:
        with tempfile.TemporaryDirectory(prefix="ploa-legal-") as tmp:
            origin=Path(tmp)/"origin.pdf";out=Path(tmp)/"text.txt"
            origin.write_bytes(raw)
            subprocess.run(["pdftotext","-f","22","-l","24","-layout","-enc","UTF-8",str(origin),str(out)],
                           check=True,timeout=25,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                           preexec_fn=_pdf_limits)
            return out.read_text(encoding="utf-8")
    except (OSError,UnicodeError,subprocess.SubprocessError) as exc:
        raise SourceError("Falha na extração das páginas 22–24 (Poppler pdftotext obrigatório)") from exc


def read_pr_document(stage: str, *, fetch: Fetch=get_bytes):
    if stage not in PR_2026:
        raise SourceError("Somente PLOA e LOA do PR 2026 estão homologados para tentativa")
    spec=PR_2026[stage]
    raw,receipt=capture(spec["url"],spec["limit"],fetch)
    text=extract_pdf_text(raw) if stage=="PLOA" else extract_html_text(raw)
    legal=parse_pr_document(text,stage)
    pub=Publication(f"state-legal-PR-2026-{stage}-{receipt['sha256']}","BR-PR",2026,spec["url"])
    result={"status":"candidate","source":"STATE_LEGAL","publication":asdict(pub),"annex":stage,
            "scope":legal.basis,"row_count":len(legal.rows),"captures":[receipt],
            "legal_projection":legal.projection(),"document_locator":spec["locator"]}
    return result,raw
