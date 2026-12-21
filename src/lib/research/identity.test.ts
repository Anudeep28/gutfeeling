import { describe, expect, it } from "vitest";
import { extractIdentifiers, parseGhsClassification, structureImageUrl } from "./identity";

describe("extractIdentifiers", () => {
  it("finds CAS and E-numbers in synonyms", () => {
    expect(extractIdentifiers(["Lecithin", "8002-43-5", "E322", "phosphatidylcholine"]))
      .toEqual({ casNumber: "8002-43-5", eNumber: "E322" });
  });

  it("normalises spaced / lower-case E-numbers and ignores lookalikes", () => {
    expect(extractIdentifiers(["e 471", "vitamin E", "E-12345"])).toEqual({ casNumber: undefined, eNumber: "E471" });
  });

  it("returns nothing when identifiers are absent", () => {
    expect(extractIdentifiers(["caffeine", "1,3,7-trimethylxanthine"]))
      .toEqual({ casNumber: undefined, eNumber: undefined });
  });
});

describe("parseGhsClassification", () => {
  it("extracts signal word, pictograms and deduped hazard statements", () => {
    const payload = {
      Record: {
        Section: [{
          Information: [
            { Value: { StringWithMarkup: [{ String: "Warning" }] } },
            { Value: { StringWithMarkup: [{ String: "https://pubchem.ncbi.nlm.nih.gov/images/ghs/GHS07.svg", Markup: [] }] } },
            { Value: { StringWithMarkup: [{ String: "H302: Harmful if swallowed (98.5%)" }] } },
            { Value: { StringWithMarkup: [{ String: "H302: Harmful if swallowed" }] } },
            { Value: { StringWithMarkup: [{ String: "H335: May cause respiratory irritation" }] } },
          ],
        }],
      },
    };
    expect(parseGhsClassification(payload)).toEqual({
      signalWord: "Warning",
      pictograms: ["GHS07"],
      hazardStatements: ["H302: Harmful if swallowed", "H335: May cause respiratory irritation"],
    });
  });

  it("returns undefined for empty or unrelated payloads", () => {
    expect(parseGhsClassification(null)).toBeUndefined();
    expect(parseGhsClassification({ Record: { Section: [] } })).toBeUndefined();
  });
});

describe("structureImageUrl", () => {
  it("builds the PubChem PNG URL for a CID", () => {
    expect(structureImageUrl(2519)).toContain("/compound/cid/2519/PNG");
  });
});
