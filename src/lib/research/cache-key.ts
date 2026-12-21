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
