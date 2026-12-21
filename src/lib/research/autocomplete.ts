/**
 * Compound name suggestions from PubChem's autocomplete service.
 * Also accepts E-numbers and CAS numbers, which PubChem indexes as synonyms,
 * so typing "E322" or "58-08-2" resolves to the compound.
 */
export function parseAutocomplete(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return [];
  const terms = (payload as { dictionary_terms?: { compound?: unknown } }).dictionary_terms?.compound;
  if (!Array.isArray(terms)) return [];
  const seen = new Set<string>();
  const suggestions: string[] = [];
  for (const term of terms) {
    if (typeof term !== "string") continue;
    const value = term.trim();
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    suggestions.push(value);
  }
  return suggestions.slice(0, 8);
}

export async function getCompoundSuggestions(query: string): Promise<string[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const url = `https://pubchem.ncbi.nlm.nih.gov/rest/autocomplete/compound/${encodeURIComponent(trimmed)}/JSON?limit=8`;
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) return [];
  return parseAutocomplete(await response.json());
}
