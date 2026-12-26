"""RREO Anexo 02: funções e subfunções do demonstrativo, sem intra-orçamentárias.

As células repetem o código de conta do quadro. As funções são identificadas
pela taxonomia oficial; subfunções seguem a ordem do demonstrativo, e só são
expostas quando conciliam exatamente, por coluna, com o pai.
Não há pagamento, natureza econômica ou orçamento proposto nesse anexo.
"""
from ploa.domain.state_indicators import _cents, _fixed, SUPPORTED_YEARS

ANNEX = "RREO-Anexo 02"
SCOPE = "rreo-anexo02-excluding-intra-v1"
ACCOUNT = "RREO2TotalDespesas"
LABEL = "Total das Despesas Exceto Intra-Orçamentárias"
TOTAL = "DESPESAS (EXCETO INTRA-ORÇAMENTÁRIAS) (I)"
END = {"DESPESAS (INTRA-ORÇAMENTÁRIAS) (II)", "TOTAL (III) = (I + II)"}
COLUMNS = {
    "approved": "DOTAÇÃO INICIAL",
    "authorized": "DOTAÇÃO ATUALIZADA (a)",
    "committed": "DESPESAS EMPENHADAS ATÉ O BIMESTRE (b)",
    "liquidated": "DESPESAS LIQUIDADAS ATÉ O BIMESTRE (d)",
}
# Nomes e códigos da Portaria MOG 42/1999; a reserva tem tratamento separado.
FUNCTIONS = dict(zip(
    [f"{i:02}" for i in range(1,29)]+["99"],
    "Legislativa|Judiciária|Essencial à Justiça|Administração|Defesa Nacional|Segurança Pública|Relações Exteriores|Assistência Social|Previdência Social|Saúde|Trabalho|Educação|Cultura|Direitos da Cidadania|Urbanismo|Habitação|Saneamento|Gestão Ambiental|Ciência e Tecnologia|Agricultura|Organização Agrária|Indústria|Comércio e Serviços|Comunicações|Energia|Transporte|Desporto e Lazer|Encargos Especiais|Reserva de Contingência".split("|")
))
_CODES={v:k for k,v in FUNCTIONS.items()}

def _column(cells, name):
    rows=[c for c in cells if c["anexo"]==ANNEX and c["rotulo"]==LABEL and c["cod_conta"]==ACCOUNT and c["coluna"]==name]
    # Não preencher ausências com zero, nem confiar na ordem se não há âncora.
    if not rows or rows[0]["conta"]!=TOTAL:
        return None, {}, {}
    total=_cents(rows[0]["value"])
    parents={};children={}; current=None; ended=False; last=""
    for cell in rows[1:]:
        title=cell["conta"]
        if title in END:
            ended=True
            continue
        if ended:
            return None, {}, {}
        if title in _CODES:
            current=_CODES[title]
            if current in parents or current<=last:
                return None, {}, {}
            last=current
            parents[current]=_cents(cell["value"])
            children[current]={}
        elif current is not None:
            # Prefixos FUxx são usados para distinguir subfunções transversais.
            if title.startswith("FU") and len(title)>5 and title[2:4].isdigit() and title[2:4]!=current:
                return None, {}, {}
            if title==TOTAL or title in children[current] or not title:
                return None, {}, {}
            children[current][title]=_cents(cell["value"])
        else:
            return None, {}, {}
    if total is None or not parents or any(v is None for v in parents.values()) or sum(parents.values())!=total:
        return None, {}, {}
    reconciled={code:rows for code,rows in children.items() if rows and
                all(v is not None for v in rows.values()) and sum(rows.values())==parents[code]}
    return total,parents,reconciled

def functions(year, cells):
    cells=list(cells)
    results={key:_column(cells,col) if year in SUPPORTED_YEARS else (None,{}, {}) for key,col in COLUMNS.items()}
    def amount(value):
        return _fixed(value,2) if value is not None else None
    codes=sorted({code for _,parents,_ in results.values() for code in parents})
    detail=[]
    for code in codes:
        names=sorted({name for _,_,children in results.values() for name in children.get(code,{})})
        detail.append({"code":code, "label":FUNCTIONS[code],
            "amounts_brl":{key:amount(parents.get(code)) for key,(_,parents,_) in results.items()},
            "subfunctions":[{"label":name,"amounts_brl":{key:amount(children.get(code,{}).get(name)) for key,(_,_,children) in results.items()}} for name in names],
            "subfunctions_reconciled":{key:code in children for key,(_,_,children) in results.items()}})
    return {"methodology":SCOPE,"totals_brl":{key:amount(total) for key,(total,_,_) in results.items()},
            "functions":detail}
