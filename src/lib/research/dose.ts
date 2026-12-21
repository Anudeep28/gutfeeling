/**
 * Health-based guidance values (ADI, TDI, UL, ...) and the arithmetic behind
 * the dose calculator. Values come from EFSA OpenFoodTox; see
 * scripts/build-openfoodtox.mjs for how the bundled dataset is produced.
 */

export type DoseReferenceKind = "ADI" | "TDI" | "TWI" | "PTWI" | "UL" | "ARfD" | "HBGV";

export type DoseReference = {
  kind: DoseReferenceKind;
  /** Numeric value in `unit`, as published. */
  value: number;
  /** Published unit, e.g. "mg/kg bw per day" or "mg/day". */
  unit: string;
  /** Value normalised to mg per kg body weight per day, when body-weight based. */
  mgPerKgBwPerDay?: number;
  /** Value normalised to mg per day, when it is an absolute daily amount (e.g. a UL). */
  mgPerDay?: number;
  population?: string;
  /** EFSA opinion / output the value was taken from. */
  sourceTitle?: string;
  sourceUrl?: string;
  year?: number;
};

export type DoseAssessment = {
  substance: string;
  casNumber?: string;
  references: DoseReference[];
};

/** Daily budget in mg for a person of `bodyWeightKg`, or null if not computable. */
export function dailyBudgetMg(reference: DoseReference, bodyWeightKg: number): number | null {
  if (!Number.isFinite(bodyWeightKg) || bodyWeightKg <= 0) return null;
  if (reference.mgPerKgBwPerDay !== undefined) return reference.mgPerKgBwPerDay * bodyWeightKg;
  if (reference.mgPerDay !== undefined) return reference.mgPerDay;
  return null;
}

/** Intake in mg from a concentration (mg per 100 g) and a portion size in grams. */
export function intakeMg(concentrationMgPer100g: number, portionGrams: number): number {
  if (!Number.isFinite(concentrationMgPer100g) || !Number.isFinite(portionGrams)) return 0;
  return (Math.max(0, concentrationMgPer100g) * Math.max(0, portionGrams)) / 100;
}

export type DoseBand = "well-within" | "within" | "above";

export function doseBand(percentOfBudget: number): DoseBand {
  if (percentOfBudget > 100) return "above";
  if (percentOfBudget > 50) return "within";
  return "well-within";
}

export function percentOfBudget(intake: number, budgetMg: number): number | null {
  if (!Number.isFinite(intake) || !Number.isFinite(budgetMg) || budgetMg <= 0) return null;
  return (Math.max(0, intake) / budgetMg) * 100;
}

/** Human-readable amount, switching units so small ADIs stay legible. */
export function formatMg(mg: number): string {
  if (!Number.isFinite(mg)) return "—";
  const abs = Math.abs(mg);
  if (abs >= 1000) return `${trim(mg / 1000)} g`;
  if (abs >= 1) return `${trim(mg)} mg`;
  if (abs >= 0.001) return `${trim(mg * 1000)} µg`;
  return `${trim(mg * 1_000_000)} ng`;
}

function trim(value: number): string {
  return String(parseFloat(value.toPrecision(3)));
}

export const DOSE_KIND_LABELS: Record<DoseReferenceKind, string> = {
  ADI: "Acceptable daily intake (ADI)",
  TDI: "Tolerable daily intake (TDI)",
  TWI: "Tolerable weekly intake (TWI)",
  PTWI: "Provisional tolerable weekly intake (PTWI)",
  UL: "Tolerable upper intake level (UL)",
  ARfD: "Acute reference dose (ARfD)",
  HBGV: "Health-based guidance value",
};

/**
 * Plain-language framing. An ADI/TDI is a lifetime daily average with safety
 * factors built in, so the wording must not turn one portion into a verdict.
 */
export function doseBandMessage(band: DoseBand, kind: DoseReferenceKind): string {
  const label = kind === "UL" ? "upper level" : kind === "ARfD" ? "acute reference dose" : `${kind}`;
  if (band === "above") {
    return kind === "ARfD"
      ? `This single portion is above the ${label}. That is a reason to look closer, not a diagnosis.`
      : `This portion alone is above the daily ${label}. The ${label} is a lifetime daily average with safety factors built in, so one day above it is not the same as harm — the pattern over time is what matters.`;
  }
  if (band === "within") return `Within the daily ${label}, but a large share of it from one portion.`;
  return `Well within the daily ${label}.`;
}
