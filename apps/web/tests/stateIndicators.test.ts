import {describe,it,expect} from 'vitest';
import {INDICATORS,percentageDecimal,validIndicators,formatReportCell} from '../src/stateIndicators';
function payload(){return {methodology:'rreo-anexo01-excluding-intra-v1',mapping_year:2025,metrics:Object.fromEntries(INDICATORS.map(i=>[i.key,{status:'available',value:'100.00',code:i.group==='revenue'?'ReceitasExcetoIntraOrcamentarias':'DespesasExcetoIntraOrcamentarias',account:'Conta',column:'Coluna'}])),percentages:{revenue_realized:'100.0',expense_committed:'100.0',expense_liquidated:'100.0',expense_paid:'100.0'}};}
describe('indicadores do RREO',()=>{
  it('preserva execução superior a 100%, precisão e nulos',()=>{
    expect(percentageDecimal('60.05','100.00')).toBe('60.1');
    expect(percentageDecimal('110.1','100')).toBe('110.1');
    expect(percentageDecimal('9007199254740993.01','9007199254740993.00')).toBe('100.0');
    expect(percentageDecimal('1','0')).toBeNull();
  });
  it('rejeita resultado incoerente, valores ocultos e ano divergente',()=>{
    const p=payload();expect(validIndicators(p,2025)).toBe(true);expect(validIndicators(p,2024)).toBe(false);
    p.percentages.expense_paid='99.0';expect(validIndicators(p,2025)).toBe(false);
    p.percentages.expense_paid='100.0';p.metrics.expense_paid!.status='missing';expect(validIndicators(p,2025)).toBe(false);
  });
  it('não apresenta percentuais em reais ou inventa unidades de colunas desconhecidas',()=>{
    expect(formatReportCell('125.25','% (c/a)',2025)).toBe('125,25%');
    expect(formatReportCell('0.10','PREVISÃO INICIAL',2025)).toBe('R$ 0,10');
    expect(formatReportCell('0.12345678','PREVISÃO INICIAL',2025)).toBe('0,12345678');
    expect(formatReportCell('0.10','Desconhecida',2025)).toBe('0,10');
    expect(formatReportCell('0.10','PREVISÃO INICIAL',2024)).toBe('0,10');
  });
});
