// SPDX-License-Identifier: AGPL-3.0-only
import {describe,expect,it} from "vitest";
import {brazilBreakdown,regionalBreakdown,incomeBreakdown,ranking,periods,units,sectors,type Sector} from "../src/pibData";

describe("Rubricas exibidas no PIB",()=>{
  it("deduz importações uma vez, sem inverter a taxa ou os estoques",()=>{
    const demand=brazilBreakdown("2026-Q3",true);
    expect(demand.rows.at(-1)).toMatchObject({value:-603544,growth:2.50});
    expect(brazilBreakdown("2025-Q4",true).rows[3]?.value).toBe(-106434);
    for(const period of periods){
      const a=brazilBreakdown(period,true),b=brazilBreakdown(period,false);
      expect(a.total).toBe(b.total);
      expect(a.growth).toBe(b.growth);
      expect(Math.abs(a.total-a.rows.reduce((n,item)=>n+item.value,0))).toBeLessThanOrEqual(3);
    }
  });
  it("separa o detalhamento das 11 atividades dos totais e preserva os dois conceitos de renda",()=>{
    for(const uf of units){
      const production=regionalBreakdown(uf);
      expect(production.rows).toHaveLength(4);
      expect(production.rows.flatMap(row=>row.children??[])).toHaveLength(11);
      expect(incomeBreakdown(uf).rows).toHaveLength(3);
    }
    expect(incomeBreakdown().rows).toHaveLength(4);
    expect(incomeBreakdown("PR").total).toBe(549973);
  });
  it("ordena as 27 UFs pelo valor da rubrica selecionada",()=>{
    for(const key of Object.keys(sectors) as Sector[]){
      const values=ranking(key).map(row=>row.value);
      expect(values).toHaveLength(27);
      expect(values).toEqual([...values].sort((a,b)=>b-a));
    }
  });
});
