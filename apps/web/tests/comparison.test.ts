import {describe,it,expect} from 'vitest';
import {decodeComparison,decodeHistory} from '../src/api';
import {STATES} from '../src/domain';
import {INDICATORS,measureInteger,measureBar,formatMeasure} from '../src/stateIndicators';
import {readSelection,selectionSearch,selectionIssue} from '../src/selection';
const base={year:2025,period:5,annex:'RREO-Anexo 01',methodology:'rreo-anexo01-excluding-intra-v1'};
const missing=(uf:string,year=2025,period=5)=>({uf,year,period,status:'unavailable',version:null,row_count:null,published_at:null,synthetic:null,indicators:null});
const available=(uf:string,year=2025,period=5)=>({...missing(uf,year,period),status:'available',version:'test-v',row_count:8,published_at:'2025-12-01',synthetic:true,indicators:{mapping_year:year,metrics:Object.fromEntries(INDICATORS.map(i=>[i.key,{status:'available',value:'1.00'}])),percentages:{revenue_realized:'100.0',expense_committed:'100.0',expense_liquidated:'100.0',expense_paid:'100.0'}}});
describe('comparação federativa',()=>{
 it('valida recorte e ausência sem inventar zero',()=>{
  const data={...base,available_count:1,states:Object.keys(STATES).map(uf=>uf==='PR'?available(uf):missing(uf))};
  expect(decodeComparison(data,true).available_count).toBe(1);expect(()=>decodeComparison(data,false)).toThrow();
  data.states[0]!.period=6;expect(()=>decodeComparison(data,true)).toThrow();
 });
 it('valida a série temporal e o mesmo bimestre nos anos',()=>{
  const h={...base,uf:'PR',bimesters:Array.from({length:6},(_,i)=>missing('PR',2025,i+1)),years:[missing('PR'),missing('PR',2026)]};
  expect(decodeHistory(h,true).bimesters).toHaveLength(6);h.years[1]!.period=6;expect(()=>decodeHistory(h,true)).toThrow();
 });
 it('conserva precisão, percentual acima de 100%, ausência e link de recorte',()=>{
  expect(measureInteger('9007199254740993.01')).toBe(900719925474099301n);
  expect(measureInteger(null)).toBeNull();expect(measureBar('200.0',40000n)).toBe(50);
  expect(formatMeasure('200.0','pct_expense_paid')).toBe('200,0%');
  const s=readSelection('?view=history&year=2025&uf=PR&period=5&measure=pct_expense_paid');expect(readSelection(selectionSearch(s))).toEqual(s);
  expect(selectionIssue('?view=compare&year=2025&period=5&version=abc')).toBe('version');expect(selectionIssue('?view=history&measure=bad')).toBe('measure');
 });
});
