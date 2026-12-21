import type { GhsClassification } from "./types";

const CAS_PATTERN = /^\d{2,7}-\d{2}-\d$/;
const E_NUMBER_PATTERN = /^E\s?(\d{3,4}[a-z]?)$/i;

/** Pull a CAS registry number and/or an EU E-number out of PubChem synonyms. */
export function extractIdentifiers(synonyms: string[]): { casNumber?: string; eNumber?: string } {
  let casNumber: string | undefined;
  let eNumber: string | undefined;
  for (const synonym of synonyms) {
    const value = synonym.trim();
    if (!casNumber && CAS_PATTERN.test(value)) casNumber = value;
    const eMatch = value.match(E_NUMBER_PATTERN);
    if (!eNumber && eMatch) eNumber = `E${eMatch[1].toLowerCase()}`;
    if (casNumber && eNumber) break;
  }
  return { casNumber, eNumber };
}

function collectStrings(node: unknown, out: string[]): void {
  if (typeof node === "string") {
    out.push(node);
  } else if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, out);
  } else if (node && typeof node === "object") {
    for (const value of Object.values(node as Record<string, unknown>)) collectStrings(value, out);
  }
}

/**
 * Parse a PubChem PUG View "GHS Classification" response.
 * The payload nests free-text strings several levels deep and repeats the same
 * classification from multiple notifiers, so we collect, classify and dedupe.
 * Returns undefined when no usable GHS data is present.
 */
export function parseGhsClassification(payload: unknown): GhsClassification | undefined {
  const strings: string[] = [];
  collectStrings(payload, strings);

  let signalWord: string | undefined;
  const pictograms = new Set<string>();
  const hazardStatements = new Set<string>();

  for (const raw of strings) {
    const value = raw.trim();
    if (!signalWord && /^(danger|warning)$/i.test(value)) {
      signalWord = value[0].toUpperCase() + value.slice(1).toLowerCase();
    }
    // Pictograms arrive as image URLs such as .../GHS07.svg or plain "GHS07".
    for (const match of value.matchAll(/\bGHS0[1-9]\b/g)) pictograms.add(match[0]);
    // Hazard statements look like "H302: Harmful if swallowed" (optionally with a % agreement suffix).
    const hazard = value.match(/^(H\d{3}[A-Za-z]?)\s*[:\-]\s*(.+)$/);
    if (hazard) {
      const text = hazard[2].replace(/\s*\(\d+(?:\.\d+)?%\)\s*$/, "").trim();
      if (text) hazardStatements.add(`${hazard[1].toUpperCase()}: ${text}`);
    }
  }

  if (!signalWord && pictograms.size === 0 && hazardStatements.size === 0) return undefined;
  return {
    signalWord,
    pictograms: [...pictograms].sort(),
    hazardStatements: [...hazardStatements].sort().slice(0, 8),
  };
}

export function structureImageUrl(cid: number): string {
  return `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cid}/PNG?image_size=large`;
}
