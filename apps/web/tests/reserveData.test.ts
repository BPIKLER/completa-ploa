// SPDX-License-Identifier: AGPL-3.0-only
import {describe, expect, it} from "vitest";
import {readFile} from "node:fs/promises";
import {gunzipSync} from "node:zlib";
import {decodeState, type Cell, type StateFunctions, type StateNature} from "../src/api";
import {STATES} from "../src/domain";
import {routeSnapshot} from "../src/pagesData";
import type {FederalComparisonResult} from "../src/federalComparison";
import {pensionBalances,reconcileReserves,reserveBalances,reserveQuery,stateColumns} from "../src/reserveData";
import {readSelection} from "../src/selection";

describe("reservas orçamentárias",()=>{
  it("aplica um único critério federal sem reaproveitar filtros da despesa",()=>{
    const s=readSelection("?view=federal&function=10&unit=12101&stage=paid&page=2");
    const f=reserveQuery(s);
    expect(f.selection).toMatchObject({function:"99",page:0,stage:"authorized",group:"nature"});
    expect(f.selection.classifications).toEqual({});
    expect(f.path).toContain("&function=99");
    const n=reserveQuery({...s,options:{reserve_cut:"nature"}});
    expect(n.selection.function).toBe("");
    expect(n.selection.classifications).toEqual({nature:"9"});
    expect(n.path).toContain("&nature=9");
    expect(n.path).not.toContain("&function=");
  });
  it("identifica o RPPS pelo código e pela coluna, sem incorporar os saldos ou aceitar duplicatas",()=>{
    const row:Cell={anexo:"RREO-Anexo 01",rotulo:"Padrão",coluna:"DOTAÇÃO INICIAL (d)",cod_conta:"ReservaDoRPPS",conta:"RESERVA DO RPPS",value:"100.01"};
    const read=(...cells:Cell[])=>pensionBalances({cells,offset:0,row_count:cells.length});
    expect(read(row,{...row,coluna:"SALDO (g) = (e-f)"},{...row,coluna:"DOTAÇÃO ATUALIZADA (e)",value:"0"})).toEqual({approved:"100.01",authorized:"0"});
    expect(read(row,row).approved).toBeNull();
    expect(read({...row,conta:"Outra"}).approved).toBeNull();
    expect(read({...row,value:"1.0001"}).approved).toBeNull();
    expect(pensionBalances({cells:[row],offset:0,row_count:30}).approved).toBeNull();
  });
  it("preserva faltas e divergências entre os anexos",()=>{
    const v={approved:"100.00",authorized:"0.00"};
    const a=reserveBalances([{code:"9",amounts_brl:v}],"9");
    expect(reconcileReserves(a,{approved:"100",authorized:"0"})).toBe("matched");
    expect(reconcileReserves(a,reserveBalances([],"99"))).toBe("incomplete");
    expect(reconcileReserves(a,{approved:"100.01",authorized:null})).toBe("different");
  });
  it("só corrige a posição datada e não presume o mês da lei",()=>{
    const v={approved:"2000.00",authorized:"7706.59"};
    expect(stateColumns(v,"2026-10",false)).toEqual(["2000.00","7706.59"]);
    expect(stateColumns(v,"2026-10",true)).toEqual(["7706.59","7633.23"]);
    expect(stateColumns({...v,authorized:null},"2026-10",true)).toEqual([null,null]);
  });
  it.skipIf(!process.env.PLOA_SNAPSHOT_DIR)("valida os dois recortes da União e os 27 RREOs de 2026",async()=>{
    const load=async<T,>(file:string):Promise<T>=>{
      const raw=await readFile(process.env.PLOA_SNAPSHOT_DIR+"/"+file);
      return JSON.parse((file.endsWith(".gz")?gunzipSync(raw):raw).toString());
    };
    for(const [cut,base,target] of [["function","96259724687.00","101123955112.00"],["nature","77235654954.00","55399939344.00"]] as const){
      const s=readSelection("?view=reserves&scope=federal&reserve_cut="+cut);
      const result=await routeSnapshot(reserveQuery(s).path,load) as FederalComparisonResult;
      expect(result.total).toMatchObject({base,target});
      expect(result.total.classificationWarning).toBeUndefined();
    }
    const incomplete:string[]=[];
    let pensionRecords=0;
    for(const uf of Object.keys(STATES)){
      const path="/api/v1/states/"+uf+"/2026/rreo/5/";
      const nature=await routeSnapshot(path+"nature",load) as StateNature;
      const functions=await routeSnapshot(path+"functions",load) as StateFunctions;
      const cells=decodeState(await routeSnapshot(path+"cells?account=ReservaDoRPPS&version="+nature.version,load),false);
      const a=reserveBalances(nature.groups,"9"),b=reserveBalances(functions.functions,"99");
      const pension=pensionBalances(cells);
      if(pension.approved!==null)pensionRecords++;
      if(uf==="PR"){
        expect(a.authorized).toBe("328677109.00");
        expect(pension.approved).toBe("1309787373");
      }
      if(reconcileReserves(a,b)==="incomplete")incomplete.push(uf);
      else expect(reconcileReserves(a,b)).toBe("matched");
    }
    expect(incomplete).toEqual(["PE","RS","TO"]);
    expect(pensionRecords).toBe(14);
  },30000);
});
