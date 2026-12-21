import { describe, expect, it } from "vitest";
// The transform lives in scripts/ so the ingest CLI can run it without a
// TypeScript build step; it is covered here against fixture sheets.
import { extractENumber, normalizeUnit, transformOpenFoodTox } from "../../../scripts/openfoodtox-core.mjs";

describe("normalizeUnit", () => {
  it("normalises body-weight units to mg/kg bw/day", () => {
    expect(normalizeUnit(5, "mg/kg bw/day")).toEqual({ mgPerKgBwPerDay: 5 });
    expect(normalizeUnit(2500, "µg/kg bw/week").mgPerKgBwPerDay).toBeCloseTo(2.5 / 7);
    expect(normalizeUnit(0.07, "mg/kg bw")).toEqual({ mgPerKgBwPerDay: 0.07 });
  });

  it("normalises absolute units to mg/day", () => {
    expect(normalizeUnit(100, "µg/day")).toEqual({ mgPerDay: 0.1 });
    expect(normalizeUnit(300, "mg/person/day")).toEqual({ mgPerDay: 300 });
  });

  it("rejects units that are not a daily human intake", () => {
    expect(normalizeUnit(10, "mg/kg")).toEqual({});
    expect(normalizeUnit(10, "%")).toEqual({});
    expect(normalizeUnit(10, undefined)).toEqual({});
  });
});

describe("extractENumber", () => {
  it("finds E-numbers in substance names", () => {
    expect(extractENumber("Acesulfame K (E 950)")).toBe("E950");
    expect(extractENumber("Aspartame")).toBeUndefined();
  });
});

function fixtureSheets() {
  return {
    REF_SUB: [
      [null, "Document UUID", "ReferenceSubstanceName", "Inventory.CASNumber", "PARAM NAME"],
      [0, "ref-1", "Aspartame", "22839-47-0", "Aspartame"],
      [1, "ref-2", "Cadmium (Cd)", "7440-43-9", "Cadmium"],
    ],
    SUB: [
      [null, "Document UUID", "ChemicalName", "ReferenceSubstance.ReferenceSubstance"],
      [0, "sub-1", "Aspartame", "ref-1"],
      [1, "sub-2", "Cadmium (Cd)", "ref-2"],
    ],
    DOSSIER: [
      [null, "Document UUID", "LiteratureReference.EFSAOutputTitle", "LiteratureReference.LinkToPersistentIdentifier", "LiteratureReference.DateOfEvaluation"],
      [0, "dossier-1", "Re-evaluation of aspartame (E 951)", "doi:10.2903/j.efsa.2013.3496", "2013-12-10"],
      [1, "dossier-2", "Cadmium in food", "doi:10.2903/j.efsa.2009.980", "2009-01-30"],
    ],
    DOSSIER_DOCS: [
      [null, "DOSSIER UUID", "DOCUMENT TYPE", "DOCUMENT SUBTYPE", "DOCUMENT UUID"],
      [0, "dossier-1", "FLEXIBLE_SUMMARY", null, "tox-1"],
      [1, "dossier-2", "FLEXIBLE_SUMMARY", null, "tox-2"],
    ],
    "FLEX_SUM.ToxRefValues": [
      [
        null,
        "Document UUID",
        "Parent UUID",
        "HumanHealthHazardCharacteristics.AcceptableDailyIntake.Adi.lowerValue",
        "HumanHealthHazardCharacteristics.AcceptableDailyIntake.Adi.upperValue",
        "HumanHealthHazardCharacteristics.AcceptableDailyIntake.Adi.Unit",
        "HumanHealthHazardCharacteristics.AcceptableDailyIntake.Population",
        "HumanHealthHazardCharacteristics.OtherReferenceValues.RefValue.lowerValue",
        "HumanHealthHazardCharacteristics.OtherReferenceValues.RefValue.upperValue",
        "HumanHealthHazardCharacteristics.OtherReferenceValues.RefValue.Unit",
        "HumanHealthHazardCharacteristics.OtherReferenceValues.Population",
        "HumanHealthHazardCharacteristics.OtherReferenceValues.ReferenceValueDescriptor",
        "HumanHealthHazardCharacteristics.OtherReferenceValues.ReferenceValueDescriptor.Other",
      ],
      [0, "tox-1", "sub-1", 40, null, "mg/kg bw/day", "consumers", null, null, null, null, null, null],
      [1, "tox-2", "sub-2", null, null, null, null, 2.5, null, "µg/kg bw/week", "consumers", "TWI", null],
      // TTC threshold for aspartame must be excluded.
      [2, "tox-1", "sub-1", null, null, null, null, 1800, null, "µg/kg bw/day", "consumers", "other:", "TTC Cramer Class I"],
      // Animal population must be excluded.
      [3, "tox-2", "sub-2", null, null, null, null, 5, null, "mg/day", "dog", "UL", null],
    ],
  };
}

describe("transformOpenFoodTox", () => {
  it("extracts ADI and TWI records with CAS, year and DOI", () => {
    const records = transformOpenFoodTox(fixtureSheets());
    expect(records).toHaveLength(2);
    const aspartame = records.find((r: { substance: string }) => r.substance === "Aspartame");
    expect(aspartame).toMatchObject({
      kind: "ADI",
      value: 40,
      mgPerKgBwPerDay: 40,
      casNumber: "22839-47-0",
      year: 2013,
      sourceUrl: "https://doi.org/10.2903/j.efsa.2013.3496",
    });
    const cadmium = records.find((r: { kind: string }) => r.kind === "TWI");
    expect(cadmium?.mgPerKgBwPerDay).toBeCloseTo(2.5 / 1000 / 7);
  });
});
