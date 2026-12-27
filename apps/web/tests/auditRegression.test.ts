import {describe,it,expect} from "vitest";
import {readSelection,selectionSearch,changeSelection,selectionIssue} from "../src/selection";
import {compareFederal,comparisonStatus} from "../src/federalComparison";
import {DIMENSIONS} from "../src/classifications";
import {STAGES,parseCents} from "../src/domain";
import type {FederalSnapshot} from "../src/pagesData";
import quality from "../../../docs/audits/fiscal-quality-2026.json";
import fiscal from "../../../docs/audits/fiscal-2026-2027.json";
describe("auditoria de semântica e rastreabilidade",()=>{
  it("reproduz toda a comparação no endereço",()=>{
    const q=readSelection("?view=federal-compare&year=2026&base_stage=proposed&prices=real&function=10&unit=12101&group=action&cmp_sort=decrease&page=2&snapshot=2026-12-26");
    expect(readSelection(selectionSearch(q))).toEqual(q);
    expect(selectionIssue(selectionSearch(q))).toBeNull();
    expect(selectionIssue("?view=federal-compare&prices=real&prices=nominal")).toBe("prices");
    expect(selectionIssue("?view=debt&snapshot=other")).toBe("snapshot");
  });
  it("preserva a UF, posição e categoria entre abas e recargas",()=>{
    let q=readSelection("?view=revenues&year=2026&scope=state&uf=SP&revenue_category=tax");
    q=readSelection(selectionSearch(changeSelection(q,{view:"debt",options:{state_debt_month:"2026-04"}})));
    expect(q.uf).toBe("SP");expect(q.options?.scope).toBe("state");expect(q.options?.state_debt_month).toBe("2026-04");
    q=readSelection(selectionSearch(changeSelection(q,{uf:"RR"})));
    expect(q.options?.state_debt_month).toBe("2026-04");
    q=readSelection(selectionSearch(changeSelection(q,{view:"fiscal-result"})));
    expect(q.uf).toBe("RR");expect(q.options?.scope).toBe("state");
  });
  const fixture=(label:string,amount:string):FederalSnapshot=>({identity:{},dimensions:DIMENSIONS.map(d=>d.key),stages:STAGES.map(s=>s.key),dictionaries:DIMENSIONS.map(d=>[["12101",d.key==="unit"?label:"Outra"]]),labels:{},rows:[[...Array(8).fill(0),amount,null,null,null,null,null,amount]]});
  it("bloqueia interpretação de crescimento quando o código muda de identidade",()=>{
    const base=fixture("Justiça Federal de Primeiro Grau","1489967679900"),target=fixture("Conselho da Justiça Federal","285029039900");
    const selected=compareFederal(base,target,new URLSearchParams("base_stage=proposed&unit=12101"));
    expect(selected.total.classificationWarning).toContain("Conselho da Justiça Federal");
    expect(comparisonStatus(selected.total,"proposed")).toContain("Equivalência");
    const grouped=compareFederal(base,target,new URLSearchParams("base_stage=proposed&group_by=unit"));
    expect(grouped.groups[0]?.classificationWarning).toBeTruthy();
  });
  it("assinala comparação de pago parcial e variação menor que 0,01%",()=>{
    const q=compareFederal(fixture("Igual","10000000"),fixture("Igual","10000001"),new URLSearchParams("base_stage=proposed"));
    expect(q.total.percent).toBe("Alta inferior a 0,01%");
    expect(comparisonStatus(q.total,"paid")).toContain("não é crescimento");
  });
  it("soma complementos FGTS sem alterar o subtotal",()=>{
    for(const [year,expected] of [["2025",14511260530n],["2026",4404029810n]] as const){
      const total=Object.entries(quality.FGTS).filter(([m])=>m.startsWith(year)).reduce((n,[,v])=>n+parseCents(v)!,0n);
      expect(total).toBe(expected);
    }
    expect(quality.contributions.SP.actual).toBe("0.02");
    expect(quality.contributions.TO.actual).toBe("383.90");
    expect(quality.contributions.AC.actual).toBeNull();
    expect(quality.annexBridge.AL.approved.difference).toBe("11433.00");
    expect(quality.annexBridge.PR.approved.difference).toBe("240795758.00");
    expect(parseCents(fiscal.states.AP.fiscal.nominal)!>0n).toBe(true);
    expect(parseCents(fiscal.states.AP.fiscal.nominalBelow)!<0n).toBe(true);
  });
});
