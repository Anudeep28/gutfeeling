import { describe, expect, it } from "vitest";
import { aggregateBioactivity, classifyStudy, evidenceMix, formatPchembl } from "./evidence-quality";
import { parseTrialStudy } from "./clinicaltrials";

describe("classifyStudy", () => {
  it("tags systematic reviews and meta-analyses first", () => {
    expect(classifyStudy({ pubTypes: ["Systematic Review", "Journal Article"] })).toBe("systematic-review");
    expect(classifyStudy({ pubTypes: ["Meta-Analysis"] })).toBe("systematic-review");
  });

  it("tags randomised trials from pub types and abstract cues", () => {
    expect(classifyStudy({ pubTypes: ["Randomized Controlled Trial"] })).toBe("randomised-trial");
    expect(
      classifyStudy({ abstract: "In a randomized double-blind placebo controlled trial, adults received caffeine." }),
    ).toBe("randomised-trial");
  });

  it("tags human, animal and in-vitro work from MeSH and text", () => {
    expect(classifyStudy({ meshHeadings: ["Humans", "Caffeine"] })).toBe("human");
    expect(classifyStudy({ meshHeadings: ["Animals", "Rats"] })).toBe("animal");
    expect(classifyStudy({ abstract: "Effects in HepG2 cells in vitro were measured." })).toBe("in-vitro");
    expect(classifyStudy({ pubTypes: ["Review"] })).toBe("review");
    expect(classifyStudy({})).toBe("other");
  });

  it("counts an evidence mix", () => {
    expect(evidenceMix(["human", "human", "animal", undefined, "review"])).toEqual({
      human: 2,
      animal: 1,
      review: 1,
    });
  });
});

describe("aggregateBioactivity", () => {
  const activities = [
    { target_pref_name: "Adenosine receptor A2a", standard_type: "Ki", pchembl_value: "7.0" },
    { target_pref_name: "Adenosine receptor A2a", standard_type: "IC50", pchembl_value: "6.5" },
    { target_pref_name: "Adenosine receptor A2a", standard_type: "Ki", pchembl_value: "7.5" },
    { target_pref_name: "Cannabinoid receptor 1", standard_type: "AC50", pchembl_value: "9.2" },
    { target_pref_name: "Some target", standard_type: "IC50", pchembl_value: "8.0", data_validity_comment: "Outside typical range" },
    { target_pref_name: "Other target", standard_type: "IC50", pchembl_value: "8.0", potential_duplicate: true },
    { target_pref_name: "Third target", standard_type: "IC50", pchembl_value: "8.0", standard_relation: ">" },
  ];

  it("keeps only clean potency measurements, repeated targets first", () => {
    const targets = aggregateBioactivity(activities);
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({
      target: "Adenosine receptor A2a",
      measurements: 3,
      bestPchembl: 7.5,
      medianPchembl: 7.0,
    });
    expect(targets[0].standardTypes).toEqual(["IC50", "Ki"]);
  });

  it("formats pChEMBL on a molar scale", () => {
    expect(formatPchembl(6)).toBe("1 µM");
    expect(formatPchembl(7)).toBe("100 nM");
    expect(formatPchembl(9)).toBe("1 nM");
  });
});

describe("parseTrialStudy", () => {
  it("parses a ClinicalTrials.gov study record", () => {
    const study = parseTrialStudy({
      protocolSection: {
        identificationModule: { nctId: "NCT03223883", briefTitle: "Curcumin and Vascular Function" },
        statusModule: { overallStatus: "COMPLETED", startDateStruct: { date: "2018-06-01" } },
        sponsorCollaboratorsModule: { leadSponsor: { name: "Diana Jalal" } },
        designModule: { phases: ["PHASE2"], enrollmentInfo: { count: 94 } },
      },
    });
    expect(study).toMatchObject({
      nctId: "NCT03223883",
      status: "completed",
      phases: ["Phase 2"],
      startYear: "2018",
      enrollment: 94,
      url: "https://clinicaltrials.gov/study/NCT03223883",
    });
    expect(parseTrialStudy({ protocolSection: {} })).toBeNull();
  });
});
