import { aggregateBioactivity, type BioactivitySummary } from "./evidence-quality";

/**
 * ChEMBL (EMBL-EBI) measured bioactivity. Data is CC BY-SA 3.0; attribution
 * is shown in the UI. The molecule is matched by exact preferred name so
 * activity is never attached to a different compound, and only clean potency
 * measurements (IC50/Ki/EC50/Kd with pChEMBL values) are aggregated.
 */

const BASE = "https://www.ebi.ac.uk/chembl/api/data";

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`ChEMBL returned ${response.status}.`);
  return response.json() as Promise<T>;
}

type RawMolecule = {
  molecule_chembl_id: string;
  pref_name?: string;
  max_phase?: string | number;
};

export async function getBioactivitySummary(compound: string): Promise<BioactivitySummary | null> {
  const moleculePayload = await fetchJson<{ molecules?: RawMolecule[] }>(
    `${BASE}/molecule.json?pref_name__iexact=${encodeURIComponent(compound)}`,
  );
  const molecule = moleculePayload.molecules?.[0];
  if (!molecule) return null;

  const activityPayload = await fetchJson<{
    activities?: Parameters<typeof aggregateBioactivity>[0];
    page_meta?: { total_count?: number };
  }>(
    `${BASE}/activity.json?molecule_chembl_id=${molecule.molecule_chembl_id}` +
      `&pchembl_value__isnull=false&limit=500`,
  );
  const targets = aggregateBioactivity(activityPayload.activities || []);
  if (targets.length === 0) return null;

  const maxPhase = Number(molecule.max_phase);
  return {
    chemblId: molecule.molecule_chembl_id,
    prefName: molecule.pref_name,
    maxPhase: Number.isFinite(maxPhase) && maxPhase > 0 ? maxPhase : undefined,
    totalActivities: activityPayload.page_meta?.total_count || 0,
    targets,
  };
}
