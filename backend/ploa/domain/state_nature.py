"""GND do RREO Anexo 01, exclui intra e refinanciamento. Não cruzar com Anexo 02."""
from ploa.domain.state_indicators import METRICS, SUPPORTED_YEARS, _cents, _fixed

GROUPS = {
    "1":("PessoalEEncargosSociais","PESSOAL E ENCARGOS SOCIAIS","Pessoal e encargos sociais"),
    "2":("JurosEEncargosDaDivida","JUROS E ENCARGOS DA DÍVIDA","Juros e encargos da dívida"),
    "3":("OutrasDespesasCorrentes","OUTRAS DESPESAS CORRENTES","Outras despesas correntes"),
    "4":("Investimentos","INVESTIMENTOS","Investimentos"),
    "5":("InversoesFinanceiras","INVERSÕES FINANCEIRAS","Inversões financeiras"),
    "6":("AmortizacaoDaDivida","AMORTIZAÇÃO DA DÍVIDA","Amortização da dívida"),
    "9":("ReservaDeContingencia","RESERVA DE CONTINGÊNCIA","Reserva de contingência"),
}
COLUMNS={key:METRICS["expense_"+name].column for key,name in
         (("approved","initial"),("authorized","updated"),("committed","committed"),("liquidated","liquidated"),("paid","paid"))}

def nature(year,cells):
    index={}
    for cell in cells:
        if cell["anexo"]=="RREO-Anexo 01" and cell["rotulo"]=="Padrão":
            index.setdefault((cell["cod_conta"],cell["coluna"]),[]).append(cell)
    def value(code,account,column):
        rows=index.get((code,column),[])
        if year not in SUPPORTED_YEARS or len(rows)!=1 or rows[0]["conta"]!=account:return None
        cents=_cents(rows[0]["value"])
        return _fixed(cents,2) if cents is not None else None
    return {"methodology":"rreo-anexo01-gnd-excluding-intra-v1",
            "groups":[{"code":code,"label":label,"amounts_brl":{key:value(account,title,col) for key,col in COLUMNS.items()}}
                      for code,(account,title,label) in GROUPS.items()]}
