import { describe, expect, it } from "vitest";
import { shareCardContent, shareCardFileName, wrapText } from "./share-card";
import type { ReportResponse } from "./types";

const data: ReportResponse = {
  evidence: {
    chemical: "aspartame",
    identity: {
      cid: 134601,
      title: "Aspartame",
      molecularFormula: "C14H18N2O5",
      casNumber: "22839-47-0",
      eNumber: "E951",
      synonyms: [],
    },
    sources: [
      { id: "PUBCHEM-1", provider: "PubChem", title: "Aspartame", url: "https://example.com", excerpt: "" },
    ],
    dose: {
      substance: "Aspartame",
      references: [{ kind: "ADI", value: 40, unit: "mg/kg bw/day", year: 2013 }],
    },
    trials: { total: 69, completed: 52, recruiting: 0, studies: [] },
  },
  report: {
    title: "Aspartame",
    plainLanguageSummary: "A low-calorie sweetener.",
    marathiSummary: "कमी कॅलरी असलेला गोड पदार्थ.",
    evidenceVerdict: "well-established",
    intakeTimeline: [],
    shortTermEffects: { heading: "", summary: "", details: [], citations: [] },
    longTermEffects: { heading: "", summary: "", details: [], citations: [] },
    reactions: [],
    sections: [],
    keyUncertainties: [],
    practicalContext: [],
    disclaimer: "Not medical advice.",
  },
};

describe("shareCardContent", () => {
  it("carries identity, dose, trials and the caution footer", () => {
    const card = shareCardContent(data, "en");
    expect(card.title).toBe("Aspartame");
    expect(card.verdict).toContain("well-established");
    expect(card.facts.join(" ")).toContain("EFSA ADI 40 mg/kg bw/day (2013)");
    expect(card.facts.join(" ")).toContain("69 registered human trials");
    expect(card.footer).toContain("not safety");
    expect(card.footer).toContain("Not medical advice");
  });

  it("uses the Marathi summary when requested and present", () => {
    expect(shareCardContent(data, "mr").summary).toContain("गोड");
    const withoutMarathi = structuredClone(data);
    delete withoutMarathi.report.marathiSummary;
    expect(shareCardContent(withoutMarathi, "mr").summary).toBe("A low-calorie sweetener.");
  });

  it("builds a safe file name and wraps text", () => {
    expect(shareCardFileName(data)).toBe("molecular-table-aspartame.png");
    expect(wrapText("one two three four five", 9)).toEqual(["one two", "three", "four five"]);
  });
});
