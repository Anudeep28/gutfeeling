import { getCompToxSources } from "./comptox";
import { getDriSources } from "./dri";
import { getExamineReference } from "./examine";
import { getKeggReactionSources } from "./kegg";
import { getReactomeSources } from "./reactome";
import { getUsdaFoodSources } from "./usda";
import { getTrialSummary } from "./clinicaltrials";
import { getBioactivitySummary } from "./chembl";
import { classifyStudy, formatPchembl } from "./evidence-quality";
import { extractIdentifiers, parseGhsClassification, structureImageUrl } from "./identity";
import type { ChemicalIdentity, EvidenceBundle, EvidenceSource, GhsClassification, SourceProvider, SourceStatus } from "./types";

const PUBCHEM = "https://pubchem.ncbi.nlm.nih.gov/rest/pug";

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`Evidence source returned status ${response.status}.`);
  return response.json() as Promise<T>;
}

async function getGhsClassification(cid: number): Promise<GhsClassification | undefined> {
  try {
    const payload = await fetchJson<unknown>(
      `https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/${cid}/JSON?heading=${encodeURIComponent("GHS Classification")}`,
    );
    return parseGhsClassification(payload);
  } catch {
    return undefined;
  }
}

type PubChemProperty = {
  CID: number;
  Title: string;
  MolecularFormula?: string;
  MolecularWeight?: string;
  ConnectivitySMILES?: string;
  XLogP?: number;
  TPSA?: number;
  HBondDonorCount?: number;
  HBondAcceptorCount?: number;
  RotatableBondCount?: number;
};

/**
 * Resolve a name/CAS/E-number to a PubChem CID with one cheap request, so
 * synonyms can share a cached report. Returns null when PubChem has no match
 * or is unreachable — callers fall back to the typed-query cache key.
 */
export async function resolveCid(chemical: string): Promise<number | null> {
  try {
    const payload = await fetchJson<{ IdentifierList?: { CID?: number[] } }>(
      `${PUBCHEM}/compound/name/${encodeURIComponent(chemical)}/cids/JSON`,
    );
    return payload.IdentifierList?.CID?.[0] ?? null;
  } catch {
    return null;
  }
}

async function getPubChem(chemical: string) {
  const name = encodeURIComponent(chemical);
  const [properties, descriptions, synonyms] = await Promise.all([
    fetchJson<{ PropertyTable: { Properties: PubChemProperty[] } }>(`${PUBCHEM}/compound/name/${name}/property/Title,MolecularFormula,MolecularWeight,ConnectivitySMILES,XLogP,TPSA,HBondDonorCount,HBondAcceptorCount,RotatableBondCount/JSON`),
    fetchJson<{ InformationList: { Information: Array<{ Description?: string; Title?: string }> } }>(`${PUBCHEM}/compound/name/${name}/description/JSON`),
    fetchJson<{ InformationList: { Information: Array<{ Synonym?: string[] }> } }>(`${PUBCHEM}/compound/name/${name}/synonyms/JSON`),
  ]);
  const property = properties.PropertyTable.Properties[0];
  if (!property) throw new Error("Chemical not found in PubChem.");
  const allSynonyms = synonyms.InformationList.Information[0]?.Synonym || [];
  const { casNumber, eNumber } = extractIdentifiers(allSynonyms);
  const identity: ChemicalIdentity = {
    cid: property.CID,
    title: property.Title || chemical,
    molecularFormula: property.MolecularFormula,
    molecularWeight: property.MolecularWeight,
    canonicalSmiles: property.ConnectivitySMILES,
    synonyms: allSynonyms.slice(0, 8),
    structureImageUrl: structureImageUrl(property.CID),
    xLogP: property.XLogP,
    tpsa: property.TPSA,
    hBondDonorCount: property.HBondDonorCount,
    hBondAcceptorCount: property.HBondAcceptorCount,
    rotatableBondCount: property.RotatableBondCount,
    casNumber,
    eNumber,
    ghs: await getGhsClassification(property.CID),
  };
  const sources: EvidenceSource[] = descriptions.InformationList.Information.slice(0, 3).map((item, index) => ({
    id: `PUBCHEM-${index + 1}`,
    provider: "PubChem",
    title: item.Title || identity.title,
    url: `https://pubchem.ncbi.nlm.nih.gov/compound/${property.CID}`,
    excerpt: item.Description || "PubChem compound record.",
  }));
  return { identity, sources };
}

async function getEuropePmc(chemical: string): Promise<EvidenceSource[]> {
  const url = new URL("https://www.ebi.ac.uk/europepmc/webservices/rest/search");
  url.search = new URLSearchParams({ query: `\"${chemical}\" AND (metabolism OR toxicology OR pharmacokinetics OR nutrition)`, format: "json", resultType: "core", pageSize: "6" }).toString();
  const data = await fetchJson<{ resultList?: { result?: Array<{ id?: string; source?: string; title?: string; abstractText?: string; authorString?: string; pubYear?: string; doi?: string; pubTypeList?: { pubType?: string[] }; meshHeadingList?: { meshHeading?: Array<{ descriptorName?: string }> } }> } }>(url.toString());
  return (data.resultList?.result || []).filter((item) => item.abstractText).map((item, index) => ({
    id: `EPMC-${index + 1}`,
    provider: "Europe PMC" as const,
    title: item.title || "Untitled publication",
    url: item.doi ? `https://doi.org/${item.doi}` : `https://europepmc.org/article/${item.source}/${item.id}`,
    excerpt: item.abstractText!,
    authors: item.authorString,
    year: item.pubYear,
    studyType: classifyStudy({
      pubTypes: item.pubTypeList?.pubType,
      meshHeadings: (item.meshHeadingList?.meshHeading || []).map((heading) => heading.descriptorName || ""),
      title: item.title,
      abstract: item.abstractText,
    }),
  }));
}

async function getEfsa(chemical: string): Promise<EvidenceSource[]> {
  const url = new URL("https://api.crossref.org/works");
  url.search = new URLSearchParams({ "query.bibliographic": chemical, "query.publisher-name": "European Food Safety Authority", rows: "4", select: "DOI,title,abstract,published,publisher" }).toString();
  const data = await fetchJson<{ message?: { items?: Array<{ DOI?: string; title?: string[]; abstract?: string; publisher?: string; published?: { "date-parts"?: number[][] } }> } }>(url.toString());
  return (data.message?.items || []).filter((item) => item.publisher?.toLowerCase().includes("food safety")).map((item, index) => ({
    id: `EFSA-${index + 1}`,
    provider: "EFSA Journal",
    title: item.title?.[0] || "EFSA publication",
    url: item.DOI ? `https://doi.org/${item.DOI}` : "https://www.efsa.europa.eu/en/publications",
    excerpt: (item.abstract || "EFSA publication metadata; consult the linked assessment for conclusions.").replace(/<[^>]+>/g, " "),
    year: String(item.published?.["date-parts"]?.[0]?.[0] || ""),
  }));
}

type Settled = { sources: EvidenceSource[]; failed: boolean };

async function settle(promise: Promise<EvidenceSource[]>): Promise<Settled> {
  try {
    return { sources: await promise, failed: false };
  } catch {
    return { sources: [], failed: true };
  }
}

async function settleValue<T>(promise: Promise<T | null>): Promise<{ value: T | null; failed: boolean }> {
  try {
    return { value: await promise, failed: false };
  } catch {
    return { value: null, failed: true };
  }
}

function toStatus(provider: SourceProvider, result: Settled, unavailable = false): SourceStatus {
  if (result.sources.length > 0) return { provider, status: "found", count: result.sources.length };
  return { provider, status: result.failed || unavailable ? "unavailable" : "no-match", count: 0 };
}

export async function gatherEvidence(chemical: string, foodSource?: EvidenceSource, foodQuery?: string): Promise<EvidenceBundle> {
  const pubchem = await getPubChem(chemical);
  const [literature, efsa, usda, kegg, reactome, comptox, trials, bioactivity] = await Promise.all([
    settle(getEuropePmc(pubchem.identity.title)),
    settle(getEfsa(pubchem.identity.title)),
    settle(foodSource ? Promise.resolve([foodSource]) : getUsdaFoodSources(chemical)),
    settle(getKeggReactionSources(pubchem.identity.cid)),
    settle(getReactomeSources(pubchem.identity.title)),
    settle(getCompToxSources(pubchem.identity.title)),
    settleValue(getTrialSummary(pubchem.identity.title)),
    settleValue(getBioactivitySummary(pubchem.identity.title)),
  ]);
  const trialSources: EvidenceSource[] = trials.value
    ? [{
        id: "CT-1",
        provider: "ClinicalTrials.gov",
        title: `Registered human trials for ${pubchem.identity.title}`,
        url: `https://clinicaltrials.gov/search?intr=${encodeURIComponent(pubchem.identity.title)}`,
        excerpt:
          `${trials.value.total} registered trials name ${pubchem.identity.title} as an intervention; ` +
          `${trials.value.completed} completed, ${trials.value.recruiting} recruiting. ` +
          `Recent examples: ${trials.value.studies.slice(0, 3).map((study) => `${study.title} (${study.nctId}, ${study.status})`).join("; ")}. ` +
          `Registration shows humans were studied; it is not evidence of efficacy or safety at dietary doses.`,
      }]
    : [];
  const chemblSources: EvidenceSource[] = bioactivity.value
    ? [{
        id: "CHEMBL-1",
        provider: "ChEMBL",
        title: `Measured bioactivity of ${bioactivity.value.prefName || pubchem.identity.title} (${bioactivity.value.chemblId})`,
        url: `https://www.ebi.ac.uk/chembl/explore/compound/${bioactivity.value.chemblId}`,
        excerpt:
          `${bioactivity.value.totalActivities} ChEMBL activity records with potency values. ` +
          `Most-measured targets: ${bioactivity.value.targets.map((target) => `${target.target} (median ${target.standardTypes.join("/")} ≈ ${formatPchembl(target.medianPchembl)}, ${target.measurements} measurements)`).join("; ")}. ` +
          `These are in-vitro measurements, not effects at dietary doses.`,
      }]
    : [];
  const dri = getDriSources(pubchem.identity.title);
  const examine = getExamineReference(chemical);
  const sourceStatuses: SourceStatus[] = [
    { provider: "PubChem", status: "found", count: pubchem.sources.length },
    toStatus("Europe PMC", literature),
    toStatus("EFSA Journal", efsa),
    // USDA / CompTox return an empty list when their API key is not configured;
    // report that as unavailable rather than implying no data exists.
    toStatus("USDA", usda, !foodSource && !process.env.USDA_API_KEY),
    toStatus("KEGG", kegg),
    toStatus("Reactome", reactome),
    toStatus("EPA CompTox", comptox, !process.env.CTX_API_KEY),
    toStatus("ClinicalTrials.gov", { sources: trialSources, failed: trials.failed }),
    toStatus("ChEMBL", { sources: chemblSources, failed: bioactivity.failed }),
    { provider: "WHO/EU DRI", status: dri.length > 0 ? "found" : "no-match", count: dri.length },
    { provider: "Examine.com", status: "found", count: 1 },
  ];
  return {
    chemical,
    identity: pubchem.identity,
    sources: [
      ...pubchem.sources,
      ...literature.sources,
      ...efsa.sources,
      ...usda.sources,
      ...kegg.sources,
      ...reactome.sources,
      ...comptox.sources,
      ...trialSources,
      ...chemblSources,
      ...dri,
      examine,
    ],
    sourceStatuses,
    trials: trials.value || undefined,
    bioactivity: bioactivity.value || undefined,
    resolvedFromFood: foodQuery,
  };
}
