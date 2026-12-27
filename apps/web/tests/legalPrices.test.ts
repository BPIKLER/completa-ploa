// SPDX-License-Identifier: AGPL-3.0-only
import {describe,expect,it} from "vitest";
import {legalAmounts} from "../src/LegalPilot";
import {parseCents} from "../src/domain";
import audit from "../../../docs/audits/pr-2026-legal-reconciliation.json";

describe("PLOA e LOA do Paraná em preços de agosto de 2026",()=>{
  const source=audit.result.comparison;
  for(const side of ["expense","revenue"] as const){
    it("preserva a fonte nominal e reconcilia centavos nos cinco recortes de "+side,()=>{
      for(const scope of ["fiscal","rpps","investment","fiscal_rpps","consolidated"] as const){
        expect(legalAmounts(scope,side,false)).toEqual({
          proposed:source.proposed_brl[scope][side],
          approved:source.approved_brl[scope][side],
          delta:source.difference_brl[scope][side]
        });
        const row=legalAmounts(scope,side,true);
        expect(parseCents(row.delta)).toBe(parseCents(row.approved)!-parseCents(row.proposed)!);
      }
      expect(legalAmounts("consolidated",side,true)).toEqual({
        proposed:"84604763264.66",approved:"84099303032.90",delta:"-505460231.76"
      });
    });
  }
});
