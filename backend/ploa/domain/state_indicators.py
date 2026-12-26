"""Indicadores comparáveis por UF: identidade exata de células, sem agregar subtotais."""
from dataclasses import dataclass
import re

REVENUE_CODE = 'ReceitasExcetoIntraOrcamentarias'
EXPENSE_CODE = 'DespesasExcetoIntraOrcamentarias'
REVENUE_ACCOUNT = 'RECEITAS (EXCETO INTRA-ORÇAMENTÁRIAS) (I)'
EXPENSE_ACCOUNT = 'DESPESAS (EXCETO INTRA-ORÇAMENTÁRIAS) (VIII)'
SCHEMA = 'rreo-anexo01-excluding-intra-v1'
# Taxonomias v13/v14. Não extrapolar automaticamente para outros exercícios.
SUPPORTED_YEARS = frozenset((2025, 2026))


@dataclass(frozen=True)
class Metric:
    code: str
    account: str
    column: str


def revenue(column):
    return Metric(REVENUE_CODE, REVENUE_ACCOUNT, column)


def expense(column):
    return Metric(EXPENSE_CODE, EXPENSE_ACCOUNT, column)


METRICS = {
    'revenue_initial': revenue('PREVISÃO INICIAL'),
    'revenue_updated': revenue('PREVISÃO ATUALIZADA (a)'),
    'revenue_realized': revenue('Até o Bimestre (c)'),
    'expense_initial': expense('DOTAÇÃO INICIAL (d)'),
    'expense_updated': expense('DOTAÇÃO ATUALIZADA (e)'),
    'expense_committed': expense('DESPESAS EMPENHADAS ATÉ O BIMESTRE (f)'),
    'expense_liquidated': expense('DESPESAS LIQUIDADAS ATÉ O BIMESTRE (h)'),
    'expense_paid': expense('DESPESAS PAGAS ATÉ O BIMESTRE (j)'),
}
PERCENTAGES = {'revenue_realized': 'revenue_updated', 'expense_committed': 'expense_updated',
               'expense_liquidated': 'expense_updated', 'expense_paid': 'expense_updated'}


def _cents(value):
    # Sem float ou arredondamento silencioso da quantia original.
    if not isinstance(value,str) or not re.fullmatch(r'-?\d{1,24}(?:\.\d{1,100})?',value,flags=re.ASCII):
        return None
    whole, _, frac=value.removeprefix('-').partition('.')
    if any(c!='0' for c in frac[2:]):
        return None
    result=int(whole)*100+int(frac[:2].ljust(2,'0'))
    return -result if value.startswith('-') else result


def _fixed(value, scale):
    return ('-' if value<0 else '')+f'{abs(value)//10**scale}.{abs(value)%10**scale:0{scale}d}'


def _percentage(numerator, denominator):
    a,b=_cents(numerator),_cents(denominator)
    if a is None or b is None or a<0 or b<=0:
        return None
    # 1 casa decimal, metade para cima, sem limitar artificialmente a 100%.
    return _fixed((2*a*1000+b)//(2*b),1)


def indicators(year, cells):
    """Conserva ausência, nulo, ambiguidade e identidade divergente como estados explícitos."""
    index={}
    for cell in cells:
        index.setdefault((cell['cod_conta'],cell['coluna']),[]).append(cell)
    result={}
    for name,metric in METRICS.items():
        matches=index.get((metric.code,metric.column),[])
        status='available';value=None
        if year not in SUPPORTED_YEARS:
            status='unsupported_year'
        elif not matches:
            status='missing'
        elif len(matches)!=1:
            status='ambiguous'
        else:
            cell=matches[0]
            if (cell['anexo'],cell['rotulo'],cell['conta'])!=('RREO-Anexo 01','Padrão',metric.account):
                status='unexpected_identity'
            elif cell['value'] is None:
                status='null_value'
            else:
                cents=_cents(cell['value'])
                if cents is None:
                    status='invalid_amount'
                else:
                    value=_fixed(cents,2)
        result[name]={'status':status,'value':value,'code':metric.code,'account':metric.account,'column':metric.column}
    return {'methodology':SCHEMA,'mapping_year':year if year in SUPPORTED_YEARS else None,'metrics':result,
            'percentages':{key:_percentage(result[key]['value'],result[den]['value']) for key,den in PERCENTAGES.items()}}
