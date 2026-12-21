function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Stable key for a generated report. The mode matters: a plain search that
 * resolved directly, a direct search that skipped the USDA nutrient picker,
 * and a nutrient chosen from a food can all produce different reports for the
 * same typed text, so they must not share a cache entry.
 */
export function reportCacheKey(params: { chemical: string; nutrient?: string; direct?: boolean }): string {
  const mode = params.nutrient ? `nutrient:${normalize(params.nutrient)}` : params.direct ? "direct" : "plain";
  return `${normalize(params.chemical)}|${mode}`;
}

/** Canonical compound-mode key: synonyms/CAS/E-numbers for one PubChem CID share a report. */
export function cidCacheKey(cid: number): string {
  return `cid:${cid}|compound`;
}

/** Cache mode stored alongside a report; nutrient reports keep food context separate. */
export function cacheMode(params: { nutrient?: string }): "compound" | "nutrient" {
  return params.nutrient ? "nutrient" : "compound";
}

/** Cached reports older than this are regenerated on the next search (if the daily limit allows). */
export const REPORT_CACHE_TTL_DAYS = 90;

export function isCacheFresh(updatedAt: Date | string, now: Date = new Date()): boolean {
  const ageMs = now.getTime() - new Date(updatedAt).getTime();
  return ageMs >= 0 && ageMs < REPORT_CACHE_TTL_DAYS * 24 * 60 * 60 * 1000;
}
