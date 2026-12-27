import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {adjustStage,compareFederal,comparisonStatus,proposalReferences} from "../src/federalComparison";
import type {FederalSnapshot} from "../src/pagesData";
import {DIMENSIONS} from "../src/classifications";
import {STAGES} from "../src/domain";
const fixture=(rows:FederalSnapshot["rows"]):FederalSnapshot=>({identity:{},dimensions:DIMENSIONS.map(d=>d.key),stages:STAGES.map(s=>s.key),dictionaries:DIMENSIONS.map(()=>[["10","Saúde"],["20","Outra"]]),labels:{},rows});
const row=(idx:number,proposed:string,paid:string|null)=>[...Array(8).fill(idx),proposed,null,null,null,null,null,paid];
describe("comparação federal",()=>{
  it("converte o autógrafo e a LOA pelo mês de cada marco, inclusive no agrupamento",()=>{
    const base=fixture([[...Array(8).fill(0),"10000","10000","10000",null,null,null,null]]);
    const target=fixture([row(0,"11000",null)]);
    for(const [stage,adjustedBase,realDelta] of [["congress_approved","103.11","6.89"],["approved","102.77","7.23"]] as const){
      const result=compareFederal(base,target,new URLSearchParams({base_stage:stage}));
      for(const entry of [result.total,result.groups[0]!]){
        expect(entry).toMatchObject({base:"100.00",target:"110.00",adjustedBase,realDelta,realPercent:null});
        expect(comparisonStatus(entry,stage)).toContain("não é crescimento");
      }
    }
    expect(adjustStage("approved",null)).toBeNull();
    expect(adjustStage("approved","-100.00")).toBe("-102.77");
    expect(adjustStage("congress_approved","0.00")).toBe("0.00");
    for(const stage of ["authorized","committed","liquidated","paid"] as const)
      expect(adjustStage(stage,"100.00")).toBeNull();
  });
  it("a referência nacional acompanha a base monetária das duas propostas",()=>{
    const real=proposalReferences(true),nominal=proposalReferences(false);
    expect(real).toHaveLength(6);
    expect(real.map(r=>r.percent)).toEqual(["+9,70%","+9,46%","+7,54%","+8,61%","+5,79%","+6,34%"]);
    expect(nominal[0]?.percent).toBe("+14,33%");
    expect(nominal[3]).toMatchObject({base:"222194996402.00",target:"251514437203.00",percent:"+13,20%"});
    expect(real[3]).toMatchObject({base:"231571625250.16",target:"251514437203.00"});
    expect(real.map(r=>r.base)).toEqual(nominal.map(r=>adjustStage("proposed",r.base)));
  });
  it("mantém centavos, diferenças negativas e ausência distinta de zero",()=>{
    const a=fixture([row(0,"10000","8001"),row(1,"5000","0")]),b=fixture([row(0,"9000",null)]);
    const q=compareFederal(a,b,new URLSearchParams({base_stage:"paid"}));
    expect(q.total).toMatchObject({base:"80.01",target:"90.00",delta:"9.99",percent:"+12,49%"});
    expect(q.groups.find(r=>r.code==="20")).toMatchObject({base:"0.00",target:null,delta:null,percent:null});
    const r=compareFederal(a,b,new URLSearchParams({base_stage:"proposed",function:"10"}));
    expect(r.total).toMatchObject({base:"100.00",target:"90.00",delta:"-10.00",percent:"−10,00%",adjustedBase:"104.22",realDelta:"-14.22",realPercent:"−13,64%"});
  });
  it.skipIf(!process.env.PLOA_SNAPSHOT_DIR)("reconcilia as duas comparações com os snapshots oficiais",()=>{
    const load=(name:string)=>JSON.parse(gunzipSync(readFileSync(process.env.PLOA_SNAPSHOT_DIR+"/"+name)).toString()) as FederalSnapshot;
    const a=load("federal.json.gz"),b=load("proposal2027.json.gz");
    expect(b.rows.length).toBe(10050);
    const paid=compareFederal(a,b,new URLSearchParams({base_stage:"paid"}));
    expect(paid.total).toMatchObject({base:"5664845787823.29",target:"7239465493926.00",delta:"1574619706102.71",adjustedBase:null,realPercent:null});
    const proposed=compareFederal(a,b,new URLSearchParams({base_stage:"proposed"}));
    expect(proposed.total).toMatchObject({base:"6332155956312.00",target:"7239465493926.00",delta:"907309537614.00",adjustedBase:"6599372937668.37",realDelta:"640092556257.63",realPercent:"+9,70%"});
    expect(compareFederal(a,b,new URLSearchParams("base_stage=approved")).total).toMatchObject({adjustedBase:"6519859392987.45",realDelta:"719606100938.55",realPercent:null});
    expect(compareFederal(a,b,new URLSearchParams("base_stage=congress_approved")).total).toMatchObject({adjustedBase:"6541780194350.22",realDelta:"697685299575.78",realPercent:null});
    for(const d of DIMENSIONS){
      const result=compareFederal(a,b,new URLSearchParams({base_stage:"proposed",group_by:d.key}));
      expect(result.groups.length).toBeGreaterThan(0);
      expect(result.total.target).toBe(proposed.total.target);
    }
    const health=compareFederal(a,b,new URLSearchParams({function:"10",group_by:"subfunction"}));
    expect(health.baseRows).toBeGreaterThan(0);expect(health.targetRows).toBeGreaterThan(0);
  });
});
