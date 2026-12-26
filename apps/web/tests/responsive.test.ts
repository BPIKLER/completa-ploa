import {describe,it,expect} from "vitest";
import {readSelection,filterSummary} from "../src/selection";

describe("Resumo de filtros recolhidos",()=>{
  it("apresenta ano e recorte do diretório sem herdar uma UF",()=>{
    expect(filterSummary(readSelection("?view=states&year=2025&period=3&uf=SP&account=A"))).toBe("2025 · 3º bimestre");
  });
  it("informa o estado, bimestre, conta filtrada e versão sem expor o hash",()=>{
    expect(filterSummary(readSelection("?view=state&year=2025&uf=PR&period=6&account=TEST01&version=abc"))).toBe("2025 · PR · 6º bimestre · Conta TEST01 · Versão fixada");
  });
  it("não apresenta filtros estaduais em uma consulta federal",()=>{
    expect(filterSummary(readSelection("?view=federal&year=2025&uf=PR&period=6&account=TEST01&version=abc"))).toBe("2025 · Versão fixada");
  });
});
