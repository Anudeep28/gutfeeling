import type { TrialStudy, TrialSummary } from "./evidence-quality";

/**
 * ClinicalTrials.gov API v2 (no key required). Counts registered trials that
 * name the compound as an intervention, plus a few recent examples. A
 * registered trial shows humans were studied — it is not evidence that the
 * compound works or is safe at dietary doses.
 */

const FIELDS = "NCTId,BriefTitle,OverallStatus,Phase,StartDate,EnrollmentCount,LeadSponsorName";

type RawStudy = {
  protocolSection?: {
    identificationModule?: { nctId?: string; briefTitle?: string };
    statusModule?: { overallStatus?: string; startDateStruct?: { date?: string } };
    sponsorCollaboratorsModule?: { leadSponsor?: { name?: string } };
    designModule?: { phases?: string[]; enrollmentInfo?: { count?: number } };
  };
};

async function fetchStudies(params: Record<string, string>): Promise<{ total: number; studies: RawStudy[] }> {
  const url = new URL("https://clinicaltrials.gov/api/v2/studies");
  url.search = new URLSearchParams({ countTotal: "true", fields: FIELDS, ...params }).toString();
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`ClinicalTrials.gov returned ${response.status}.`);
  const payload = (await response.json()) as { totalCount?: number; studies?: RawStudy[] };
  return { total: payload.totalCount || 0, studies: payload.studies || [] };
}

export function parseTrialStudy(raw: RawStudy): TrialStudy | null {
  const section = raw.protocolSection;
  const nctId = section?.identificationModule?.nctId;
  const title = section?.identificationModule?.briefTitle;
  if (!nctId || !title) return null;
  return {
    nctId,
    title,
    status: (section?.statusModule?.overallStatus || "UNKNOWN").replace(/_/g, " ").toLowerCase(),
    phases: (section?.designModule?.phases || []).map((phase) =>
      phase === "NA" ? "Not applicable" : phase.replace("PHASE", "Phase "),
    ),
    startYear: section?.statusModule?.startDateStruct?.date?.slice(0, 4),
    enrollment: section?.designModule?.enrollmentInfo?.count,
    sponsor: section?.sponsorCollaboratorsModule?.leadSponsor?.name,
    url: `https://clinicaltrials.gov/study/${nctId}`,
  };
}

export async function getTrialSummary(compound: string): Promise<TrialSummary | null> {
  const intervention = `"${compound}"`;
  const [all, completed, recruiting] = await Promise.all([
    fetchStudies({ "query.intr": intervention, pageSize: "5", sort: "LastUpdatePostDate:desc" }),
    fetchStudies({
      "query.intr": intervention,
      pageSize: "1",
      "filter.advanced": "AREA[OverallStatus]COMPLETED",
    }),
    fetchStudies({
      "query.intr": intervention,
      pageSize: "1",
      "filter.advanced": "AREA[OverallStatus]RECRUITING",
    }),
  ]);
  if (all.total === 0) return null;
  return {
    total: all.total,
    completed: completed.total,
    recruiting: recruiting.total,
    studies: all.studies
      .map(parseTrialStudy)
      .filter((study): study is TrialStudy => study !== null),
  };
}
