import {describe,it,expect} from "vitest";
import {readFile} from "node:fs/promises";
import {gunzipSync,gzipSync} from "node:zlib";
import {queryFederal,routeSnapshot,decodeSnapshotPayload,type FederalSnapshot} from "../src/pagesData";
import {decodeExplore,decodeCoverage,decodeComparison,decodeStatus,decodePublications,decodeHistory} from "../src/api";
import {DIMENSIONS} from "../src/classifications";
import {STAGES} from "../src/domain";

describe("static snapshot",()=>{
  it("decodes both hosted gzip bytes and already decompressed HTTP bodies",async()=>{
    const source=JSON.stringify({amount:"6344324749874.00"});
    const gzip=gzipSync(source);
    expect(await decodeSnapshotPayload(new Response(Uint8Array.from(gzip)),true)).toEqual(JSON.parse(source));
    expect(await decodeSnapshotPayload(new Response(source),true)).toEqual(JSON.parse(source));
  });
  it("retains exact and missing amounts, not floats or invented zero",()=>{
    const snapshot:FederalSnapshot={identity:{version:"v"},dimensions:DIMENSIONS.map(d=>d.key),stages:STAGES.map(s=>s.key),
      dictionaries:DIMENSIONS.map(()=>[["10","Saúde"],["20","Outra"]]),labels:{},rows:[
        [0,0,0,0,0,0,0,0,"9007199254740993",null,"100","100","100","100","100"],
        [0,1,0,1,0,0,0,0,"1","1","200","200","200","200","200"]
      ]};
    const r=queryFederal(snapshot,new URLSearchParams("function=10"),"explore") as {amounts_brl:Record<string,string|null>};
    expect(r.amounts_brl.proposed).toBe("90071992547409.94");
    expect(r.amounts_brl.congress_approved).toBeNull();
    expect(r.amounts_brl.approved).toBe("3.00");
  });
  it.skipIf(!process.env.PLOA_SNAPSHOT_DIR)("matches real DuckDB results and supports all 27 states",async()=>{
    const load=async <T,>(file:string):Promise<T>=>{
      const raw=await readFile(process.env.PLOA_SNAPSHOT_DIR+"/"+file);
      return JSON.parse((file.endsWith(".gz")?gunzipSync(raw):raw).toString());
    };
    const baseline=JSON.parse(await readFile(process.env.PLOA_SNAPSHOT_EXPECTED!,"utf8")) as {kind:string;params:Record<string,string>;expected:unknown}[];
    for(const test of baseline){
      const actual=await routeSnapshot("https://local/api/v1/federal/2026/"+test.kind+"?"+new URLSearchParams(test.params),load);
      // Provenance route differs intentionally between API and static site.
      if(test.kind==="explore"){
        const decoded=decodeExplore(actual,false);
        expect({...decoded,provenance:""}).toEqual({...test.expected as object,provenance:""});
      }else expect(actual).toEqual(test.expected);
    }
    expect(decodeStatus(await routeSnapshot("/api/v1/status",load)).active_publications).toBe(55);
    expect(decodePublications(await routeSnapshot("/api/v1/publications?limit=100",load),false).items).toHaveLength(55);
    const coverage=decodeCoverage(await routeSnapshot("/api/v1/states/2026/rreo/5/coverage",load),false);
    expect(coverage.available_count).toBe(27);
    expect(decodeComparison(await routeSnapshot("/api/v1/states/2026/rreo/5/comparison",load),false).available_count).toBe(27);
    for(const state of coverage.states){
      const data=await routeSnapshot("/api/v1/states/"+state.uf+"/2026/rreo/5/cells?limit=25",load) as {cells:unknown[];row_count:number};
      expect(data.row_count).toBe(state.row_count);expect(data.cells).toHaveLength(25);
      const history=decodeHistory(await routeSnapshot("/api/v1/states/"+state.uf+"/2026/rreo/5/history",load),false);
      expect(history.bimesters.filter(s=>s.status==="available")).toHaveLength(1);
    }
  },90000);
});
