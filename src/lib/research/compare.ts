import { evidenceMix, STUDY_TYPE_LABELS, type StudyType } from "./evidence-quality";
import type { ReportResponse } from "./types";

export type CompareRow = { label: string; values: [string, string] };

function guidanceValue(data: ReportResponse): string {
  const reference = data.evidence.dose?.references[0];
  if (!reference) return "No EFSA guidance value retrieved";
  return `${reference.kind} ${reference.value} ${reference.unit}${reference.year ? ` (${reference.year})` : ""}`;
}

function trialsValue(data: ReportResponse): string {
  const trials = data.evidence.trials;
  if (!trials) return "No registered trials retrieved";
  return `${trials.total} registered · ${trials.completed} completed · ${trials.recruiting} recruiting`;
}

function mixValue(data: ReportResponse): string {
  const mix = evidenceMix(data.evidence.sources.map((source) => source.studyType));
  const entries = (Object.entries(mix) as Array<[StudyType, number]>).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return "Not tagged (older report)";
  return entries.map(([type, count]) => `${STUDY_TYPE_LABELS[type]} ${count}`).join(" · ");
}

function bioactivityValue(data: ReportResponse): string {
  const bioactivity = data.evidence.bioactivity;
  if (!bioactivity) return "No qualifying ChEMBL potency data";
  const top = bioactivity.targets[0];
  return top
    ? `${bioactivity.totalActivities} records · most measured: ${top.target} (${top.measurements})`
    : `${bioactivity.totalActivities} records`;
}

/**
 * Side-by-side rows for comparing two reports. Deliberately descriptive —
 * no winner, no score — because compounds differ in dose, use and context.
 */
export function compareRows(a: ReportResponse, b: ReportResponse): CompareRow[] {
  const pair = (label: string, pick: (data: ReportResponse) => string): CompareRow => ({
    label,
    values: [pick(a), pick(b)],
  });
  return [
    pair("Evidence verdict", (data) => data.report.evidenceVerdict),
    pair("Formula", (data) => data.evidence.identity.molecularFormula || "—"),
    pair("Molecular weight", (data) =>
      data.evidence.identity.molecularWeight ? `${data.evidence.identity.molecularWeight} g/mol` : "—"),
    pair("CAS / E-number", (data) =>
      [data.evidence.identity.casNumber, data.evidence.identity.eNumber].filter(Boolean).join(" · ") || "—"),
    pair("XLogP (fat/water)", (data) =>
      data.evidence.identity.xLogP !== undefined ? String(data.evidence.identity.xLogP) : "—"),
    pair("EFSA guidance value", guidanceValue),
    pair("Human trials", trialsValue),
    pair("Evidence mix", mixValue),
    pair("Measured bioactivity", bioactivityValue),
    pair("Sources retrieved", (data) => String(data.evidence.sources.length)),
    pair("Plain-language summary", (data) => data.report.plainLanguageSummary),
  ];
}
