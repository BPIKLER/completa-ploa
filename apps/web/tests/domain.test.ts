import { describe, expect, it } from "vitest";
import { formatBRL, parseCents, percent, barWidth, STAGES, REGIONS, STATES } from "../src/domain";
import { readSelection, selectionSearch, changeSelection, selectionIssue, type Selection } from "../src/selection";
import { decodeFederal, decodePublications, decodeCoverage, ApiError } from "../src/api";

describe("valores em centavos", () => {
  it("preserva precisão e localidade", () => {
    expect(parseCents("9007199254740993.01")).toBe(900719925474099301n);
    expect(formatBRL("9007199254740993.01")).toBe("R$ 9.007.199.254.740.993,01");
    expect(formatBRL("-0.01")).toBe("-R$ 0,01");
    expect(formatBRL(null)).toBe("Não disponível");
    expect(formatBRL("0.00")).toBe("R$ 0,00");
  });
  it("não inventa percentuais quando denominador não é válido", () => {
    expect(percent("70.00", "90.00")).toBe("77,8%");
    expect(percent("110.00", "100.00")).toBe("110,0%");
    expect(percent(null, "100.00")).toBeNull();
    expect(percent("1.00", "0.00")).toBeNull();
    expect(percent("-1.00", "10.00")).toBeNull();
    expect(barWidth("-2.00", "10.00")).toBe(0);
    expect(barWidth("5.00", "10.00")).toBe(50);
  });
  it("mantém sete etapas distintas", () => expect(STAGES.map(x => x.key)).toEqual(
    ["proposed", "congress_approved", "approved", "authorized", "committed", "liquidated", "paid"]));
});

describe("URL reproduzível", () => {
  it("preserva seleção explicitamente fixada", () => {
    const s = readSelection("?view=state&year=2025&uf=PR&period=6&version=siconfi-abc&account=A01&page=3");
    expect(s).toMatchObject({view:"state", year:2025, uf:"PR", period:6, version:"siconfi-abc", account:"A01", page:3});
    expect(readSelection(selectionSearch(s))).toEqual(s);
  });
  it("rejeita parâmetros fora do contrato", () => {
    expect(readSelection("?year=9999&view=evil&uf=ZZ&period=8&version=../secret&page=-5")).toMatchObject(
      {view:"federal", year:2026, uf:"PR", period:5, version:"", page:0});
  });
  it("sinaliza links inválidos antes de qualquer consulta, sem substituir versão", () => {
    expect(selectionIssue("?view=federal&year=2025&version=../private")).toBe("version");
    expect(selectionIssue("?view=state&year=2025&uf=ZZ&period=6")).toBe("uf");
    expect(selectionIssue("?year=2025&year=2026")).toBe("year");
    expect(selectionIssue("?view=state&year=2025&uf=PR&period=6&account=A01&version=valid-123")).toBeNull();
  });
  it("remove versão ao trocar escopo e mantém ao mudar filtros", () => {
    const s:Selection=readSelection("?year=2025&version=siop-a&function=10");
    expect(changeSelection(s,{year:2026})).toMatchObject({version:"", function:"",page:0});
    expect(changeSelection(s,{function:"12"})).toMatchObject({version:"siop-a",function:"12"});
  });
});

describe("contrato de dados públicos", () => {
  it("recusa contrato monetário em float, ausente ou sintético sem modo de teste", () => {
    const data={status:"published", version:"test-a", publication:{id:"x",fiscal_year:2025,jurisdiction:"BR",source_uri:"https://example.org"},scope:"OFSS",synthetic:true,published_at:"2025-01-01",provenance:"/api/v1/publications/test-a",row_count:1,
      amounts_brl:Object.fromEntries(STAGES.map(x=>[x.key,"0.10"])),functions:[]};
    expect(()=>decodeFederal(data,false)).toThrow(ApiError);
    expect(decodeFederal(data,true).amounts_brl.paid).toBe("0.10");
    expect(()=>decodeFederal({...data,amounts_brl:{...data.amounts_brl,paid:0.1}},true)).toThrow(ApiError);
    expect(()=>decodeFederal({...data,amounts_brl:{...data.amounts_brl,paid:undefined}},true)).toThrow(ApiError);
  });
  it("recusa lista de publicações malformada", () => {
    expect(()=>decodePublications({items:[{synthetic:false}],total:1,limit:50,offset:0},false)).toThrow(ApiError);
    expect(decodePublications({items:[],total:0,limit:50,offset:0},false).items).toEqual([]);
  });
});


describe("navegação federativa",()=>{
  it("divide as 27 UFs sem duplicação",()=>{
    const codes=REGIONS.flatMap(r=>[...r.states]);
    expect(new Set(codes).size).toBe(27);
    expect([...codes].sort()).toEqual(Object.keys(STATES).sort());
  });
  it("preserva exercício e bimestre no diretório, sem herdar versão de outra UF",()=>{
    const detail=readSelection("?view=state&year=2025&uf=PR&period=3&version=pr-v&account=A&page=2");
    const directory=changeSelection(detail,{view:"states"});
    expect(selectionSearch(directory)).toBe("?view=states&year=2025&period=3&uf=PR");
    expect(readSelection(selectionSearch(directory))).toMatchObject({view:"states",year:2025,period:3,version:"",account:"",page:0});
    expect(changeSelection(directory,{view:"state",uf:"SP"})).toMatchObject({year:2025,period:3,uf:"SP",version:"",page:0});
    expect(selectionIssue("?view=states&year=2025&period=3&uf=PR")).toBeNull();
  });
  it("recusa cobertura incompleta, duplicada ou sintética na interface pública",()=>{
    const items=Object.keys(STATES).map(uf=>({uf,status:"unavailable",version:null,row_count:null,published_at:null,synthetic:null}));
    const raw={year:2025,period:6,annex:"RREO-Anexo 01",available_count:0,states:items};
    expect(decodeCoverage(raw,false).states).toHaveLength(27);
    expect(()=>decodeCoverage({...raw,states:items.slice(1)},false)).toThrow(ApiError);
    expect(()=>decodeCoverage({...raw,states:[items[1],...items.slice(1)]},false)).toThrow(ApiError);
    const active={...items[0],status:"available",version:"example-v",row_count:10,published_at:"2025-01-02",synthetic:true};
    const synthetic={...raw,available_count:1,states:[active,...items.slice(1)]};
    expect(()=>decodeCoverage(synthetic,false)).toThrow(ApiError);
    expect(decodeCoverage(synthetic,true).available_count).toBe(1);
    expect(()=>decodeCoverage({...synthetic,available_count:2},true)).toThrow(ApiError);
  });
});
