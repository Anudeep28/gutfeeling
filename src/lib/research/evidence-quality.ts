/**
 * Evidence-quality context: what kind of studies sit behind a report.
 *
 * - Europe PMC papers are tagged by study type (systematic review, RCT,
 *   human, animal, in vitro, review) from publication types, MeSH headings
 *   and abstract cues. Tags are heuristics for orientation, not a formal
 *   risk-of-bias assessment, and the UI says so.
 * - ClinicalTrials.gov shows whether humans have actually been studied in
 *   registered trials. A registered trial is not evidence of efficacy.
 * - ChEMBL shows measured in-vitro bioactivity (binding/functional potency
 *   against named targets). Potency in a dish is not an effect at dietary
 *   doses, and the UI says so.
 */

export type StudyType =
  | "systematic-review"
  | "randomised-trial"
  | "human"
  | "animal"
  | "in-vitro"
  | "review"
  | "other";

export const STUDY_TYPE_LABELS: Record<StudyType, string> = {
  "systematic-review": "Systematic review / meta-analysis",
  "randomised-trial": "Randomised trial",
  human: "Human study",
  animal: "Animal study",
  "in-vitro": "In vitro / cell study",
  review: "Review",
  other: "Other / unclassified",
};

export function classifyStudy(input: {
  pubTypes?: string[];
  meshHeadings?: string[];
  title?: string;
  abstract?: string;
}): StudyType {
  const pubTypes = (input.pubTypes || []).map((value) => value.toLowerCase());
  const mesh = new Set((input.meshHeadings || []).map((value) => value.toLowerCase()));
  const text = `${input.title || ""} ${input.abstract || ""}`.toLowerCase();

  if (pubTypes.some((type) => type.includes("systematic review") || type.includes("meta-analysis"))) {
    return "systematic-review";
  }
  if (/systematic review|meta-analysis/.test(text) && pubTypes.some((type) => type.includes("review"))) {
    return "systematic-review";
  }
  if (
    pubTypes.some((type) => type.includes("randomized controlled trial") || type.includes("randomised controlled trial")) ||
    /\brandomi[sz]ed\b.*\b(double-blind|placebo|crossover|controlled trial)\b/.test(text)
  ) {
    return "randomised-trial";
  }
  if (mesh.has("humans") || /\b(participants|volunteers|patients|adults|children) (were|received|consumed|took)\b/.test(text)) {
    return "human";
  }
  if (
    mesh.has("animals") ||
    [...mesh].some((heading) => /^(rats?|mice|mouse|rabbits?|dogs?|pigs?|swine)$/.test(heading)) ||
    /\b(rats|mice|rabbits|hamsters|zebrafish|drosophila)\b/.test(text)
  ) {
    return "animal";
  }
  if (
    mesh.has("cells, cultured") ||
    mesh.has("in vitro techniques") ||
    /\b(in vitro|cell line|hepg2|caco-2|hek293|mcf-7|cultured cells)\b/.test(text)
  ) {
    return "in-vitro";
  }
  if (pubTypes.some((type) => type.includes("review"))) return "review";
  return "other";
}

export type EvidenceMix = Partial<Record<StudyType, number>>;

export function evidenceMix(studyTypes: Array<StudyType | undefined>): EvidenceMix {
  const mix: EvidenceMix = {};
  for (const type of studyTypes) {
    if (!type) continue;
    mix[type] = (mix[type] || 0) + 1;
  }
  return mix;
}

export type TrialStudy = {
  nctId: string;
  title: string;
  status: string;
  phases: string[];
  startYear?: string;
  enrollment?: number;
  sponsor?: string;
  url: string;
};

export type TrialSummary = {
  /** Registered trials naming the compound as an intervention. */
  total: number;
  completed: number;
  recruiting: number;
  studies: TrialStudy[];
};

export type BioactivityTarget = {
  target: string;
  /** Number of qualifying measurements against this target. */
  measurements: number;
  /** Strongest reported potency, as pChEMBL (-log10 molar). */
  bestPchembl: number;
  /** Median potency across measurements, as pChEMBL. */
  medianPchembl: number;
  standardTypes: string[];
};

export type BioactivitySummary = {
  chemblId: string;
  prefName?: string;
  /** Highest clinical phase ChEMBL records for the molecule, if any. */
  maxPhase?: number;
  totalActivities: number;
  targets: BioactivityTarget[];
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

type RawActivity = {
  target_pref_name?: string;
  standard_type?: string;
  pchembl_value?: string | number;
  assay_type?: string;
  data_validity_comment?: string | null;
  potential_duplicate?: boolean;
  standard_relation?: string;
};

const QUALIFYING_TYPES = new Set(["IC50", "Ki", "EC50", "Kd"]);

/**
 * Aggregate ChEMBL activities by target, keeping only clean potency
 * measurements (IC50/Ki/EC50/Kd with a pChEMBL value, no validity flags, no
 * duplicates). Targets with repeated measurements rank first, which keeps
 * single outlier assays from dominating the picture.
 */
export function aggregateBioactivity(activities: RawActivity[], limit = 6): BioactivityTarget[] {
  const byTarget = new Map<string, { values: number[]; types: Set<string> }>();
  for (const activity of activities) {
    if (!activity.target_pref_name || !activity.standard_type) continue;
    if (!QUALIFYING_TYPES.has(activity.standard_type)) continue;
    if (activity.data_validity_comment || activity.potential_duplicate) continue;
    if (activity.standard_relation && activity.standard_relation !== "=") continue;
    const pchembl = Number(activity.pchembl_value);
    if (!Number.isFinite(pchembl)) continue;
    const entry = byTarget.get(activity.target_pref_name) || { values: [], types: new Set<string>() };
    entry.values.push(pchembl);
    entry.types.add(activity.standard_type);
    byTarget.set(activity.target_pref_name, entry);
  }
  return [...byTarget.entries()]
    .map(([target, entry]) => ({
      target,
      measurements: entry.values.length,
      bestPchembl: Math.max(...entry.values),
      medianPchembl: median(entry.values),
      standardTypes: [...entry.types].sort(),
    }))
    .sort((a, b) => b.measurements - a.measurements || b.medianPchembl - a.medianPchembl)
    .slice(0, limit);
}

/** pChEMBL 6 ≈ 1 µM, 7 ≈ 100 nM, 9 ≈ 1 nM. Render the molar scale plainly. */
export function formatPchembl(pchembl: number): string {
  const molar = Math.pow(10, -pchembl);
  if (molar >= 1e-6) return `${trim(molar * 1e6)} µM`;
  if (molar >= 1e-9) return `${trim(molar * 1e9)} nM`;
  return `${trim(molar * 1e12)} pM`;
}

function trim(value: number): string {
  return String(parseFloat(value.toPrecision(2)));
}
