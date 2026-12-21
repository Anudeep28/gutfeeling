import { describe, expect, it } from "vitest";
import { compareRows } from "./compare";
import type { ReportResponse } from "./types";

function report(overrides: Partial<ReportResponse["evidence"]>, verdict: ReportResponse["report"]["evidenceVerdict"]): ReportResponse {
  return {
    evidence: {
      chemical: "x",
      identity: { cid: 1, title: "X", synonyms: [] },
      sources: [],
      ...overrides,
    },
    report: {
      title: "X",
      plainLanguageSummary: "Summary.",
      evidenceVerdict: verdict,
      intakeTimeline: [],
      shortTermEffects: { heading: "", summary: "", details: [], citations: [] },
      longTermEffects: { heading: "", summary: "", details: [], citations: [] },
      reactions: [],
      sections: [],
      keyUncertainties: [],
      practicalContext: [],
      disclaimer: "",
    },
  };
}

describe("compareRows", () => {
  it("builds descriptive side-by-side rows without a winner", () => {
    const a = report(
      {
        identity: { cid: 2519, title: "Caffeine", molecularFormula: "C8H10N4O2", casNumber: "58-08-2", synonyms: [] },
        trials: { total: 1263, completed: 824, recruiting: 121, studies: [] },
        dose: {
          substance: "Caffeine",
          references: [{ kind: "ADI", value: 3, unit: "mg/kg bw/day", year: 2015 }],
        },
      },
      "well-established",
    );
    const b = report({}, "limited");
    const rows = compareRows(a, b);
    const byLabel = Object.fromEntries(rows.map((row) => [row.label, row.values]));
    expect(byLabel["Evidence verdict"]).toEqual(["well-established", "limited"]);
    expect(byLabel["CAS / E-number"][0]).toBe("58-08-2");
    expect(byLabel["EFSA guidance value"][0]).toContain("ADI 3 mg/kg bw/day (2015)");
    expect(byLabel["EFSA guidance value"][1]).toContain("No EFSA guidance value");
    expect(byLabel["Human trials"][0]).toContain("1263 registered");
    expect(byLabel["Human trials"][1]).toContain("No registered trials");
  });
});
