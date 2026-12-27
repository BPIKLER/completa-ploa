// SPDX-License-Identifier: AGPL-3.0-only
import {describe,expect,it} from "vitest";
import {changeSelection,readSelection,selectionIssue,selectionSearch,type Selection} from "../src/selection";
import {scopeFor,subnav,destination,topicFor,topics} from "../src/navigation";
import {closingMonth,isUpdatedPosition,reprice} from "../src/monthlyIpca";
import {shortBRL} from "../src/domain";

function open(s:Selection,patch:Partial<Selection>){
  const link=selectionSearch(changeSelection(s,patch));
  expect(selectionIssue(link)).toBeNull();
  return readSelection(link);
}

describe("Navegação por assunto, esfera e consulta",()=>{
  it("oferece os cinco assuntos nas duas esferas e conserva a UF e o IPCA",()=>{
    expect(topics.map(([,label])=>label)).toEqual(["Receitas","Despesas","PIB","Reservas","Dívida"]);
    let s=readSelection("?view=state&uf=BA&prices=real");
    for(const [key] of topics){
      for(const scope of ["federal","state"] as const){
        s=open(s,destination(s,key,scope,true));
        expect([topicFor(s),scopeFor(s),s.uf,s.options?.prices]).toEqual([key,scope,"BA","real"]);
        const items=subnav(s,true);
        if(items.length)expect(items.filter(i=>i.active)).toHaveLength(1);
        for(const item of items){
          const next=open(s,item.patch);
          expect(subnav(next,true).find(i=>i.active)?.label).toBe(item.label);
        }
      }
    }
  });
  it("alterna Brasil e UF no PIB, preserva a escolha de período e recusa combinações inválidas",()=>{
    const base=readSelection("?view=pib&pib_view=expenditure&pib_period=2025-Q4&uf=BA");
    const state=open(base,destination(base,"pib","state",true));
    expect(state.options?.pib_view).toBe("production");
    expect(state.uf).toBe("BA");
    const compare=open(state,{options:{pib_view:"compare",pib_sector:"industry"}});
    const br=open(compare,destination(compare,"pib","federal",true));
    expect(br.options).toMatchObject({scope:"federal",pib_view:"production",pib_period:"2025-Q4"});
    expect(selectionSearch(br)).not.toContain("year=");
    for(const param of ["pib_view=compare","pib_view=expenditure&scope=state","pib_period=2026-Q4","period=6","pib_sector=unknown"]){
      expect(selectionIssue("?view=pib&"+param)).not.toBeNull();
    }
  });
  it("leva Saúde e os filtros avançados para o comparativo e de volta sem levar a versão",()=>{
    const s=readSelection("?view=federal&function=10&nature=3&group=subfunction&version=siop-1");
    const next=open(s,subnav(s,true)[1]!.patch);
    expect(next).toMatchObject({view:"federal-compare",function:"10",group:"subfunction",classifications:{nature:"3"},version:""});
    expect(open(next,subnav(next,true)[0]!.patch)).toMatchObject({view:"federal",function:"10",classifications:{nature:"3"}});
  });
  it("navega nas mesmas consultas de comparação e história sem misturar medidas",()=>{
    for(const view of ["compare","history"]){
      const s=readSelection("?view="+view+"&uf=SP&measure=revenue_updated&compare_region=Sul");
      const next=open(s,destination(s,"expenses","state",true));
      expect(next).toMatchObject({view,measure:"expense_updated",uf:"SP",options:{compare_region:"Sul"}});
      expect(open(next,destination(next,"revenues","state",true)).measure).toBe("revenue_updated");
    }
  });
  it("aceita links antigos e mantém o resultado fiscal em Receitas",()=>{
    const s=readSelection("?view=fiscal-result&scope=state&uf=AP");
    expect(topicFor(s)).toBe("revenues");
    expect(open(s,destination(s,"revenues","federal",true)).view).toBe("fiscal-result");
    expect(open(s,destination(s,"debt","state",true)).uf).toBe("AP");
    expect(open(s,destination(s,"reserves","state",false)).view).toBe("reserves");
    for(const params of ["reserve_cut=all","debt_view=invalid","prices=fake","prices=real&prices=nominal","period=6"]){
      expect(selectionIssue("?view=reserves&"+params)).not.toBeNull();
    }
  });
  it("distingue posição atualizada de fluxo, percentual e valor inicial",()=>{
    expect(closingMonth(2026,5)).toBe("2026-10");
    expect(closingMonth(2026,6)).toBeNull();
    expect(closingMonth(2026,7)).toBeNull();
    expect(reprice("7706.59","2026-10")).toBe("7633.23");
    expect(["expense_updated","revenue_updated","expense_paid","revenue_realized","pct_expense_paid","expense_initial"].map(isUpdatedPosition)).toEqual([true,true,false,false,false,false]);
  });
  it("arredonda o resumo ao centésimo da unidade sem transformar ausência em zero",()=>{
    expect(shortBRL("6332155956312.00")).toBe("R$ 6,33 tri");
    expect(shortBRL("1995000000.00")).toBe("R$ 2,00 bi");
    expect(shortBRL(null)).toBeNull();
    expect(shortBRL("0.12")).toBeNull();
  });
});
