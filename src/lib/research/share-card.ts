import type { ReportResponse } from "./types";

export type ShareCardContent = {
  title: string;
  verdict: string;
  summary: string;
  facts: string[];
  footer: string;
};

/**
 * Content for the downloadable share card. Kept pure and testable; the
 * canvas drawing lives in the page. The card must carry the same caution
 * as the report: verdict describes evidence, not safety, and it is not
 * medical advice.
 */
export function shareCardContent(data: ReportResponse, language: "en" | "mr"): ShareCardContent {
  const { identity, dose, trials, sources } = data.evidence;
  const facts: string[] = [];
  if (identity.molecularFormula) facts.push(`Formula ${identity.molecularFormula}`);
  if (identity.casNumber) facts.push(`CAS ${identity.casNumber}`);
  if (identity.eNumber) facts.push(identity.eNumber);
  const reference = dose?.references[0];
  if (reference) {
    facts.push(
      `EFSA ${reference.kind} ${reference.value} ${reference.unit}${reference.year ? ` (${reference.year})` : ""}`,
    );
  }
  if (trials) facts.push(`${trials.total} registered human trials · ${trials.completed} completed`);
  facts.push(`${sources.length} evidence records reviewed`);

  const summary =
    language === "mr" && data.report.marathiSummary
      ? data.report.marathiSummary
      : data.report.plainLanguageSummary;

  return {
    title: identity.title,
    verdict: `Evidence: ${data.report.evidenceVerdict}`,
    summary,
    facts,
    footer:
      "Molecular Table · evidence-led food-chemical research. The verdict describes the evidence, not safety. Not medical advice.",
  };
}

export function shareCardFileName(data: ReportResponse): string {
  const slug = data.evidence.identity.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `molecular-table-${slug || "report"}.png`;
}

/** Wrap text to a max character count per line (canvas measures separately). */
export function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && line.length + 1 + word.length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}
