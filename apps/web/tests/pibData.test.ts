// SPDX-License-Identifier: AGPL-3.0-only
import {describe,expect,it} from "vitest";
import national from "../../../docs/audits/pib-brasil.json";
import regional from "../../../docs/audits/pib-estados.json";
import income from "../../../docs/audits/pib-renda.json";
import regionalIncome from "../../../docs/audits/pib-renda-estados.json";

const periods=national.periods;
const ufs="AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");
const keys=<T extends object>(obj:T)=>Object.keys(obj) as Array<keyof T>;
const sum=(xs:number[])=>xs.reduce((a,b)=>a+b,0);
// Cada parcela e o total foram arredondados em separado ao milhão.
// O desvio máximo é 0,5 por valor. O erro observado é sempre inteiro.
function reconcile(label:string,total:number,parts:number[]){
  expect([total,...parts].every(Number.isSafeInteger),label).toBe(true);
  expect(Math.abs(sum(parts)-total),label).toBeLessThanOrEqual(Math.floor((parts.length+1)/2));
}

describe("PIB · contas do IBGE em milhões de reais",()=>{
  it("confere unidade, fonte e cobertura das 27 UFs sem adicionar Brasil à soma",()=>{
    for(const data of [national,regional,income,regionalIncome]){
      expect(data.unit).toBe("R$ milhões");
      expect(new URL(data.source).hostname).toMatch(/\.ibge\.gov\.br$/);
    }
    for(const data of [regional.rows,regionalIncome.rows])expect(Object.keys(data).sort()).toEqual(ufs);
    for(const data of [regional.activities,regional.growth,regionalIncome.details]){
      expect(Object.keys(data).sort()).toEqual([...ufs,"BR"].sort());
    }
  });

  it("reconcilia produção e despesa em cada período, deduzindo importações uma única vez",()=>{
    for(const [period,{amounts:a,volume}] of Object.entries(periods)){
      reconcile(period+" · indústria",a.industry,[a.extractive,a.manufacturing,a.utilities,a.construction]);
      reconcile(period+" · serviços",a.services,[a.trade,a.transport,a.communications,a.finance,a.housing,a.public,a.other]);
      reconcile(period+" · VAB",a.added,[a.agriculture,a.industry,a.services]);
      reconcile(period+" · produção",a.gdp,[a.added,a.taxes]);
      expect(a.imports).toBeGreaterThan(0);
      reconcile(period+" · despesa",a.gdp,[a.households,a.government,a.fixed,a.inventories,a.exports,-a.imports]);
      expect(Object.keys(volume).sort()).toEqual(Object.keys(a).filter(k=>k!=="inventories").sort());
      expect(Object.values(volume).every(Number.isFinite)).toBe(true);
    }
    expect(periods["2025-Q4"].amounts.inventories).toBe(-106434);
    expect(periods["2026-Q3"].amounts.imports).toBe(603544);
  });

  it("reconstitui os acumulados com trimestres correntes e preserva as taxas em volume do IBGE",()=>{
    for(const [period,quarters] of [
      ["2025-YTD",["2025-Q1","2025-Q2","2025-Q3"]],
      ["2026-YTD",["2026-Q1","2026-Q2","2026-Q3"]],
      ["2025",["2025-Q1","2025-Q2","2025-Q3","2025-Q4"]]
    ] as const){
      const values=periods[period].amounts;
      for(const k of keys(values))reconcile(period+" · "+k,values[k],quarters.map(q=>periods[q].amounts[k]));
    }
    // Taxas contra o mesmo período do ano anterior, sem somar trimestres ou dividir valores nominais.
    expect(periods["2026-YTD"]).toMatchObject({amounts:{gdp:10176150},volume:{gdp:1.93,imports:3.13,fixed:-0.12}});
    expect(periods["2025-YTD"].amounts.gdp).toBe(9516302);
    expect(periods["2026-Q3"]).toMatchObject({amounts:{gdp:3453734},volume:{gdp:1.07,imports:2.5}});
    expect(periods["2025-Q4"].volume.imports).toBe(-0.15);
    expect(periods["2025"]).toMatchObject({amounts:{gdp:12817533},volume:{gdp:2.51}});
  });

  it("confere produção, onze atividades industriais e de serviços e crescimento regional de 2024",()=>{
    const br=periods["2024"];
    expect(regional.year).toBe(2024);
    expect(regional.brazil.gdp).toBe(11779251);
    expect(br.amounts).toMatchObject(regional.brazil);
    expect(regional.growth.BR).toBe(br.volume.gdp);
    expect(regional.growth).toMatchObject({BR:3.42,MS:-4.37,PB:6.51});
    expect(regional.rows.PR.gdp).toBe(726629);
    const mapping={
      industry:{
        "Indústrias extrativas":"extractive",
        "Indústrias de transformação":"manufacturing",
        "Eletricidade e gás, água, esgoto, atividades de gestão de resíduos e descontaminação":"utilities",
        "Construção":"construction"
      },
      services:{
        "Comércio e reparação de veículos automotores e motocicletas":"trade",
        "Transporte, armazenagem e correio":"transport",
        "Informação e comunicação":"communications",
        "Atividades financeiras, de seguros e serviços relacionados":"finance",
        "Atividades imobiliárias":"housing",
        "Administração, defesa, educação e saúde públicas e seguridade social":"public",
        "Outros serviços":"other"
      },
    } as const;
    for(const k of keys(regional.brazil))reconcile(k,regional.brazil[k],Object.values(regional.rows).map(r=>r[k]));
    for(const uf of keys(regional.rows)){
      const r=regional.rows[uf];
      expect(Number.isFinite(regional.growth[uf])).toBe(true);
      reconcile(uf,r.gdp,[r.agriculture,r.industry,r.services,r.taxes]);
      for(const k of keys(mapping)){
        const detail=regional.activities[uf][k];
        expect(Object.keys(detail).sort()).toEqual(Object.keys(regional.activities.BR[k]).sort());
        reconcile(uf+" · "+k,r[k],Object.values(detail));
      }
    }
    for(const k of keys(mapping)){
      const components:Record<string,number>=regional.activities.BR[k];
      expect(Object.keys(components).sort()).toEqual(Object.keys(mapping[k]).sort());
      for(const [label,key] of Object.entries(mapping[k])){
        const nationalValue=br.amounts[key];
        expect(components[label],label).toBe(nationalValue);
        reconcile(label,nationalValue,keys(regional.rows).map(uf=>(regional.activities[uf][k] as Record<string,number>)[label]!));
      }
    }
  });

  it("reconcilia a renda de 2021 com o PIB nacional, preservando a rubrica estadual agregada",()=>{
    expect([income.year,regionalIncome.year]).toEqual([2021,2021]);
    expect(income.gdp).toBe(9012142);
    expect(income.gdp).toBe(periods["2021"].amounts.gdp);
    const parts=income.rows.map(row=>row.value);
    expect(parts).toEqual([2795014+639009+100625,701521,3376868,1413401-14296]);
    expect(sum(parts)).toBe(income.gdp);
    expect(regionalIncome.brazil).toEqual({gdp:income.gdp,wages:parts[0],mixedAndSurplus:parts[1]!+parts[2]!,taxes:parts[3]});
    for(const k of keys(regionalIncome.brazil))reconcile(k,regionalIncome.brazil[k],Object.values(regionalIncome.rows).map(r=>r[k]));
    for(const k of keys(regionalIncome.details.BR))reconcile(k,regionalIncome.details.BR[k],keys(regionalIncome.rows).map(uf=>regionalIncome.details[uf][k]));
    for(const uf of keys(regionalIncome.rows)){
      const r=regionalIncome.rows[uf],d=regionalIncome.details[uf];
      reconcile(uf+" · remuneração",r.wages,[d.salaries,d.contributions]);
      reconcile(uf+" · impostos",r.taxes,[d.productTaxes,d.otherTaxes]);
      reconcile(uf+" · renda",r.gdp,[r.wages,r.mixedAndSurplus,r.taxes]);
    }
    expect(regionalIncome.details.AC.otherTaxes).toBe(-27);
  });
});
