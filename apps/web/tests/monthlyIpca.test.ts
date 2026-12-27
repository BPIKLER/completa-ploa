// SPDX-License-Identifier: AGPL-3.0-only
import {describe,expect,it} from "vitest";
import fiscal from "../../../docs/audits/fiscal-2026-2027.json";
import {priceSeries,reprice,sumYtd} from "../src/monthlyIpca";

describe("IPCA mensal do IBGE · preços de agosto de 2026",()=>{
  it("respeita o sinal, os centavos, a data-base e as lacunas",()=>{
    expect(reprice("100.00","2025-01")).toBe("107.33");
    expect(reprice("-100.00","2026-10")).toBe("-99.05");
    expect(reprice("123456789098765.43","2026-08")).toBe("123456789098765.43");
    expect(reprice(null,"2025-01")).toBeNull();
    expect(reprice("1.00","2026-12")).toBeNull();
    expect(reprice("0.00","2025-01")).toBe("0.00");
  });

  it("corrige cada fluxo antes de acumular RTN e Banco Central",()=>{
    const revenues=priceSeries(fiscal.rtn.months,"flow",true);
    expect(sumYtd(revenues,"2025","10","grossRevenue")).toBe("2487349766718.43");
    expect(sumYtd(revenues,"2026","10","grossRevenue")).toBe("2645130234147.98");
    expect(sumYtd(revenues,"2026","01","grossRevenue")).toBe("331000381098.42");
    const fiscalResult=priceSeries(fiscal.central.months,"flow",true);
    expect(sumYtd(fiscalResult,"2026","10","primary")).toBe("-43296936451.94");
    expect(sumYtd(fiscalResult,"2025","10","primary")).toBe("-64175993331.73");
  });

  it("não calcula um total com meses ou observações ausentes",()=>{
    const sample={"2026-01":{x:"100.00",y:null},"2026-03":{x:"90.00"}};
    expect(sumYtd(sample,"2026","03","x")).toBeNull();
    expect(sumYtd(sample,"2026","01","y")).toBeNull();
    expect(sumYtd(sample,"2026","01","z")).toBeNull();
    expect(sumYtd(sample,"2026","00","x")).toBeNull();
  });

  it("corrige a DPF, a DBGG e a DLSP e preserva as proporções do PIB",()=>{
    const nominal=fiscal.debt.months;
    expect(priceSeries(nominal,"dpf",true)["2026-10"]?.total).toBe("9410134242928.93");
    expect(priceSeries(nominal,"dpf",false)["2026-10"]?.total).toBe("9500571377413.45");
    const macro=priceSeries(fiscal.macroDebt.months,"macro",true)["2026-10"];
    const original=fiscal.macroDebt.months["2026-10"];
    expect(macro?.dbggGDP).toBe(original.dbggGDP);
    expect(macro?.dlspGDP).toBe(original.dlspGDP);
    expect(macro?.dbgg).toBe(reprice(original.dbgg,"2026-10"));
    expect(macro?.dlsp).toBe(reprice(original.dlsp,"2026-10"));
  });

  it("preserva DCL negativa, RCL, limites e percentuais oficiais nas 27 UFs",()=>{
    const period="2025-12";
    expect(priceSeries(fiscal.states.PR.debt,"rgf",true)[period]?.net).toBe("-3603796610.16");
    for(const state of Object.values(fiscal.states)){
      const real=priceSeries(state.debt,"rgf",true);
      for(const [month,raw] of Object.entries(state.debt)){
        expect(real[month]).toMatchObject({
          gross:reprice(raw.gross,month),deductions:reprice(raw.deductions,month),net:reprice(raw.net,month),
          ratio:raw.ratio,rcl:raw.rcl,limit:raw.limit
        });
      }
    }
  });
});
