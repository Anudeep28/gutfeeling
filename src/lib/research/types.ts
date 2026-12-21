export type EvidenceSource = {
  id: string;
  provider: "PubChem" | "Europe PMC" | "EFSA Journal" | "EFSA OpenFoodTox" | "USDA" | "KEGG" | "Examine.com" | "Reactome" | "WHO/EU DRI" | "EPA CompTox" | "ClinicalTrials.gov" | "ChEMBL";
  title: string;
  url: string;
  excerpt: string;
  authors?: string;
  year?: string;
  /** Heuristic study-type tag for literature sources (evidence mix). */
  studyType?: import("./evidence-quality").StudyType;
};

export type UsdaNutrient = {
  id: number;
  name: string;
  amount: number;
  unit: string;
};

export type UsdaFoodDiscovery = {
  fdcId: number;
  description: string;
  dataType: string;
  nutrients: UsdaNutrient[];
};

export type GhsClassification = {
  signalWord?: string;
  pictograms: string[];
  hazardStatements: string[];
};

export type ChemicalIdentity = {
  cid: number;
  title: string;
  molecularFormula?: string;
  molecularWeight?: string;
  canonicalSmiles?: string;
  synonyms: string[];
  structureImageUrl?: string;
  xLogP?: number;
  tpsa?: number;
  hBondDonorCount?: number;
  hBondAcceptorCount?: number;
  rotatableBondCount?: number;
  casNumber?: string;
  eNumber?: string;
  ghs?: GhsClassification;
};

export type SourceProvider = EvidenceSource["provider"];

export type SourceStatus = {
  provider: SourceProvider;
  status: "found" | "no-match" | "unavailable";
  count: number;
};

import type { DoseAssessment } from "./dose";

export type EvidenceBundle = {
  chemical: string;
  identity: ChemicalIdentity;
  sources: EvidenceSource[];
  /** Per-provider outcome, so "no data" is distinguishable from "source failed". Optional for reports cached before this field existed. */
  sourceStatuses?: SourceStatus[];
  /** EFSA OpenFoodTox guidance values for the dose calculator, when ingested and matched. */
  dose?: DoseAssessment;
  /** Registered human trials naming the compound (ClinicalTrials.gov). */
  trials?: import("./evidence-quality").TrialSummary;
  /** Measured in-vitro bioactivity by target (ChEMBL). */
  bioactivity?: import("./evidence-quality").BioactivitySummary;
  resolvedFromFood?: string;
};

export type ReportSection = {
  heading: string;
  summary: string;
  details: string[];
  citations: string[];
};

export type ReactionEntry = {
  summary: string;
  reactants: string[];
  products: string[];
  enzymes?: string[];
  citations: string[];
};

export type ChemicalReport = {
  title: string;
  plainLanguageSummary: string;
  /** Plain-language summary in Marathi (Devanagari), generated with the report. */
  marathiSummary?: string;
  evidenceVerdict: "well-established" | "moderate" | "limited" | "conflicting";
  intakeTimeline: ReportSection[];
  shortTermEffects: ReportSection;
  longTermEffects: ReportSection;
  reactions: ReactionEntry[];
  sections: ReportSection[];
  keyUncertainties: string[];
  practicalContext: string[];
  disclaimer: string;
};

export type ReportResponse = {
  evidence: EvidenceBundle;
  report: ChemicalReport;
  cached?: boolean;
  /** Cached report past its TTL, served because the daily new-search limit was reached. */
  stale?: boolean;
  cacheKey?: string;
  remaining?: number;
};

export type HistoryEntry = {
  cacheKey: string;
  query: string;
  nutrient: string | null;
  title: string;
  sourceCount: number;
  bookmarked: boolean;
  createdAt: string;
};

export type ResearchResponse = ReportResponse | {
  selection: UsdaFoodDiscovery;
};
