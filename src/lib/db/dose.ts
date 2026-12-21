import { query } from "./client";
import type { ChemicalIdentity, EvidenceBundle } from "@/lib/research/types";
import type { DoseAssessment, DoseReference, DoseReferenceKind } from "@/lib/research/dose";

interface DbDoseReference {
  substance: string;
  cas_number: string | null;
  kind: DoseReferenceKind;
  value: number;
  unit: string;
  mg_per_kg_bw_per_day: number | null;
  mg_per_day: number | null;
  population: string | null;
  source_title: string | null;
  source_url: string | null;
  year: number | null;
}

const KIND_ORDER: Record<string, number> = { ADI: 0, TDI: 1, TWI: 2, PTWI: 2, UL: 3, ARfD: 4, HBGV: 5 };
const POPULATION_ORDER: Record<string, number> = {
  consumers: 0,
  adults: 1,
  adolescents: 2,
  children: 3,
  toddlers: 4,
  infants: 5,
  "pregnant women": 6,
  "lactating women": 7,
  elderly: 8,
};

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").replace(/[()]/g, "").trim();
}

/**
 * Look up EFSA OpenFoodTox guidance values for a resolved compound.
 * Matching is by CAS number first, then E-number, then exact normalised
 * name/alias — never fuzzy, so a calculator value is never attached to the
 * wrong substance. Returns null when the table is empty (ingest not run yet)
 * or nothing matches; callers distinguish those via `doseTableLoaded`.
 */
export async function getDoseAssessment(identity: ChemicalIdentity): Promise<DoseAssessment | null> {
  const names = [identity.title, ...identity.synonyms].map(normalizeName).filter(Boolean);
  const result = await query<DbDoseReference>(
    `SELECT substance, cas_number, kind, value, unit, mg_per_kg_bw_per_day, mg_per_day,
            population, source_title, source_url, year
     FROM dose_references
     WHERE ($1::text IS NOT NULL AND cas_number = $1)
        OR ($2::text IS NOT NULL AND e_number = $2)
        OR normalized_name = ANY($3::text[])
        OR aliases && $3::text[]`,
    [identity.casNumber || null, identity.eNumber || null, names],
  );
  if (result.rows.length === 0) return null;

  // If CAS matched, prefer those rows over name-only matches for other salts.
  const casRows = identity.casNumber
    ? result.rows.filter((row) => row.cas_number === identity.casNumber)
    : [];
  const rows = casRows.length > 0 ? casRows : result.rows;

  const references: DoseReference[] = rows
    .map((row) => ({
      kind: row.kind,
      value: row.value,
      unit: row.unit,
      mgPerKgBwPerDay: row.mg_per_kg_bw_per_day ?? undefined,
      mgPerDay: row.mg_per_day ?? undefined,
      population: row.population || undefined,
      sourceTitle: row.source_title || undefined,
      sourceUrl: row.source_url || undefined,
      year: row.year || undefined,
    }))
    .sort(
      (a, b) =>
        (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) ||
        (POPULATION_ORDER[a.population || ""] ?? 9) - (POPULATION_ORDER[b.population || ""] ?? 9) ||
        (b.year || 0) - (a.year || 0),
    )
    .slice(0, 12);

  return {
    substance: rows[0].substance,
    casNumber: rows[0].cas_number || identity.casNumber,
    references,
  };
}

export async function doseTableLoaded(): Promise<boolean> {
  const result = await query<{ count: number }>("SELECT COUNT(*)::int AS count FROM dose_references");
  return (result.rows[0]?.count || 0) > 0;
}


/**
 * Attach EFSA OpenFoodTox guidance values to an evidence bundle when the
 * dataset has been ingested and the compound matches. Never throws: a
 * missing table or lookup error leaves the bundle unchanged, and a loaded
 * table with no match is reported as a no-match source status.
 */
export async function attachDoseAssessment(evidence: EvidenceBundle): Promise<EvidenceBundle> {
  if (evidence.dose) return evidence;
  try {
    const dose = await getDoseAssessment(evidence.identity);
    const loaded = dose ? true : await doseTableLoaded();
    const sourceStatuses = [
      ...(evidence.sourceStatuses || []).filter((entry) => entry.provider !== "EFSA OpenFoodTox"),
      {
        provider: "EFSA OpenFoodTox" as const,
        status: dose ? ("found" as const) : loaded ? ("no-match" as const) : ("unavailable" as const),
        count: dose?.references.length || 0,
      },
    ];
    if (!dose) return { ...evidence, sourceStatuses };
    const excerpt = dose.references
      .map(
        (reference) =>
          `${reference.kind}: ${reference.value} ${reference.unit}` +
          `${reference.population ? ` (${reference.population})` : ""}` +
          `${reference.year ? `, EFSA ${reference.year}` : ""}`,
      )
      .join("; ");
    return {
      ...evidence,
      dose,
      sourceStatuses,
      sources: [
        ...evidence.sources.filter((source) => source.provider !== "EFSA OpenFoodTox"),
        {
          id: "OFT-1",
          provider: "EFSA OpenFoodTox" as const,
          title: `Health-based guidance values for ${dose.substance} (EFSA OpenFoodTox 3.0)`,
          url: dose.references[0]?.sourceUrl || "https://zenodo.org/records/19388272",
          excerpt,
          year: dose.references[0]?.year ? String(dose.references[0].year) : undefined,
        },
      ],
    };
  } catch {
    return evidence;
  }
}
