"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type {
  EvidenceSource,
  HistoryEntry,
  ReportResponse,
  ResearchResponse,
  ReactionEntry,
  ReportSection,
  SourceStatus,
  UsdaFoodDiscovery,
} from "@/lib/research/types";
import {
  dailyBudgetMg,
  doseBand,
  doseBandMessage,
  DOSE_KIND_LABELS,
  formatMg,
  intakeMg,
  percentOfBudget,
  type DoseAssessment,
} from "@/lib/research/dose";

const examples = ["Caffeine", "Orange fruit", "E322", "58-08-2", "Curcumin"];
const DAILY_SEARCH_LIMIT = 15;
const LOADING_STEPS = [
  "Resolving identity in PubChem",
  "Reading literature and EFSA assessments",
  "Checking pathways, reactions and toxicity records",
  "Writing the citation-linked report",
];

export default function Home() {
  const [chemical, setChemical] = useState("");
  const [result, setResult] = useState<ReportResponse | null>(null);
  const [selection, setSelection] = useState<UsdaFoodDiscovery | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [user, setUser] = useState<{ email: string; role: string } | null>(null);
  const [remaining, setRemaining] = useState(DAILY_SEARCH_LIMIT);
  const [authLoading, setAuthLoading] = useState(true);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const suggestionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const response = await fetch("/api/reports/history");
      if (!response.ok) return;
      const payload = await response.json();
      setHistory(payload.data.history || []);
    } catch {
      // History is supplementary; a failure should not block searching.
    }
  }, []);

  const openCachedReport = useCallback(async (cacheKey: string) => {
    setLoadingStep(0);
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/reports/history?cacheKey=${encodeURIComponent(cacheKey)}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || "Could not reopen that report.");
      setSelection(null);
      setResult(payload.data as ReportResponse);
      setChemical(payload.data.evidence.chemical);
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "Could not reopen that report.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    async function fetchSession() {
      try {
        const response = await fetch("/api/auth/me");
        if (!response.ok) {
          window.location.href = "/login";
          return;
        }
        const payload = await response.json();
        setUser(payload.data.user);
        setRemaining(payload.data.remaining);
        void loadHistory();
        const shared = new URLSearchParams(window.location.search).get("report");
        if (shared) void openCachedReport(shared);
      } catch {
        window.location.href = "/login";
      } finally {
        setAuthLoading(false);
      }
    }
    void fetchSession();
  }, [loadHistory, openCachedReport]);

  useEffect(() => {
    if (!loading) return;
    const timer = setInterval(
      () => setLoadingStep((step) => Math.min(step + 1, LOADING_STEPS.length - 1)),
      3500,
    );
    return () => clearInterval(timer);
  }, [loading]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  function onChemicalChange(value: string) {
    setChemical(value);
    if (suggestionTimer.current) clearTimeout(suggestionTimer.current);
    if (value.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    suggestionTimer.current = setTimeout(async () => {
      try {
        const response = await fetch(`/api/autocomplete?q=${encodeURIComponent(value.trim())}`);
        if (!response.ok) return;
        const payload = await response.json();
        setSuggestions(payload.data.suggestions || []);
      } catch {
        setSuggestions([]);
      }
    }, 300);
  }

  async function requestResearch(nutrient?: string, direct = false, chemicalOverride?: string) {
    const query = (chemicalOverride ?? chemical).trim();
    if (!query) return;
    setSuggestions([]);
    setLoadingStep(0);
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chemical: query, nutrient, direct }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || "Research failed.");
      const data = payload.data as ResearchResponse;
      if ("selection" in data) {
        setSelection(data.selection);
      } else {
        setSelection(null);
        setResult(data);
        if (typeof data.remaining === "number") {
          setRemaining(data.remaining);
        } else if (!data.cached) {
          setRemaining((r) => Math.max(0, r - 1));
        }
        void loadHistory();
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Research failed.");
    } finally {
      setLoading(false);
    }
  }

  function research(event: FormEvent) {
    event.preventDefault();
    setSelection(null);
    void requestResearch();
  }

  async function toggleBookmark(entry: HistoryEntry) {
    const bookmarked = !entry.bookmarked;
    setHistory((items) => items.map((item) => (item.cacheKey === entry.cacheKey ? { ...item, bookmarked } : item)));
    try {
      await fetch("/api/reports/history", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cacheKey: entry.cacheKey, bookmarked }),
      });
      void loadHistory();
    } catch {
      void loadHistory();
    }
  }

  if (authLoading) {
    return <main><p className="loading-auth">Loading…</p></main>;
  }

  return (
    <main>
      <header className="nav">
        <a className="brand" href="#top">MOLECULAR TABLE <span>β</span></a>
        <div className="nav-actions">
          <a href="#method">Method</a>
          {history.length > 0 && <a href="#history">History</a>}
          <span className="user-pill">{user?.email}</span>
          <span className="limit-pill">{remaining} / {DAILY_SEARCH_LIMIT} new searches today</span>
          {user?.role === "admin" && <Link href="/admin">Admin</Link>}
          <button className="logout" onClick={() => void logout()}>Logout</button>
        </div>
      </header>
      <section className="hero" id="top">
        <p className="eyebrow">Evidence-led food chemistry</p>
        <h1>From molecule<br />to <em>meaning.</em></h1>
        <p className="intro">Enter a food, nutrient, chemical, E-number (E322) or CAS number (58-08-2). Foods are matched in USDA first so you can choose a measured nutrient; individual compounds continue through the scientific evidence sources even when USDA has no match. Repeat searches reopen instantly and do not count against your daily limit.</p>
        <form onSubmit={research}>
          <label htmlFor="chemical">Food, nutrient, chemical, E-number or CAS number</label>
          <div className="search">
            <input
              id="chemical"
              value={chemical}
              onChange={(event) => onChemicalChange(event.target.value)}
              placeholder="e.g. caffeine, orange fruit, E322, sodium benzoate"
              maxLength={120}
              autoComplete="off"
            />
            <button disabled={loading}>{loading ? "Researching…" : "Build report →"}</button>
          </div>
          {suggestions.length > 0 && !loading && (
            <ul className="suggestions" aria-label="Compound suggestions">
              {suggestions.map((suggestion) => (
                <li key={suggestion}>
                  <button
                    type="button"
                    onClick={() => {
                      setChemical(suggestion);
                      setSelection(null);
                      void requestResearch(undefined, false, suggestion);
                    }}
                  >
                    {suggestion}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </form>
        <div className="examples"><span>Try</span>{examples.map((example) => <button key={example} onClick={() => setChemical(example)}>{example}</button>)}</div>
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      {history.length > 0 && !loading && (
        <section className="history" id="history">
          <p className="eyebrow">Your reports</p>
          <h2>Reopen free, any time.</h2>
          <div className="history-list">
            {history.map((entry) => (
              <div className="history-item" key={entry.cacheKey}>
                <button className="history-open" onClick={() => void openCachedReport(entry.cacheKey)}>
                  <b>{entry.title}</b>
                  <span>
                    {entry.nutrient ? `${entry.query} · ${entry.nutrient}` : entry.query}
                    {` · ${entry.sourceCount} sources · ${new Date(entry.createdAt).toLocaleDateString()}`}
                  </span>
                </button>
                <button
                  className={entry.bookmarked ? "bookmark active" : "bookmark"}
                  aria-label={entry.bookmarked ? `Remove bookmark for ${entry.title}` : `Bookmark ${entry.title}`}
                  onClick={() => void toggleBookmark(entry)}
                >
                  {entry.bookmarked ? "★" : "☆"}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {selection && !loading && <section className="nutrient-picker">
        <p className="eyebrow">USDA FoodData Central match</p>
        <h2>What would you like to research?</h2>
        <div className="food-match"><span>You searched for</span><b>“{chemical}”</b><span>USDA matched</span><b>{selection.description}</b></div>
        <div className="research-choice">
          <h3>Research your original input</h3>
          <p>Build an evidence report about the food, nutrient, or chemical you entered.</p>
          <button className="direct-research" onClick={() => void requestResearch(undefined, true)}>Build a report about “{chemical}” →</button>
        </div>
        <div className="choice-divider"><span>or</span></div>
        <div className="research-choice">
          <h3>Research a nutrient in this food</h3>
          <p>Choose any measured nutrient below to build its detailed evidence report. Amounts are shown per 100 g.</p>
        </div>
        <div className="nutrient-grid">{selection.nutrients.map((nutrient) => <button key={nutrient.id} onClick={() => void requestResearch(nutrient.name)}><b>{nutrient.name}</b><span>{nutrient.amount} {nutrient.unit} per 100 g</span><strong>Build {nutrient.name} report →</strong></button>)}</div>
      </section>}

      {!result && !selection && !loading && <section className="framework" id="method"><p className="eyebrow">The reasoning chain</p><h2>A chemical is not simply<br />“good” or “bad.”</h2><div className="steps">{["Identity", "Exposure", "ADME", "Reactions", "Short-term", "Long-term"].map((step, index) => <div key={step}><b>0{index + 1}</b><span>{step}</span></div>)}</div><p className="method-copy">Impact emerges from structure × dose × route × duration × susceptibility. The report follows that chain and marks where evidence ends and inference begins.</p></section>}

      {loading && (
        <section className="loading" aria-live="polite">
          <div className="spinner" />
          <ol className="loading-steps">
            {LOADING_STEPS.map((step, index) => (
              <li key={step} className={index < loadingStep ? "done" : index === loadingStep ? "active" : ""}>
                {index < loadingStep ? "✓ " : ""}{step}
              </li>
            ))}
          </ol>
        </section>
      )}

      {result && <ReportView data={result} />}
      <footer>
        <div>Built by Eneru · Powered by PubChem, Europe PMC, EFSA, USDA FoodData Central, KEGG, Reactome, WHO/EU DRI, Examine.com, and DeepSeek</div>
        <div>Research aid only · Not medical advice · Verify decisions with qualified professionals</div>
      </footer>
    </main>
  );
}

function sourceStatuses(data: ReportResponse): SourceStatus[] {
  if (data.evidence.sourceStatuses?.length) return data.evidence.sourceStatuses;
  // Reports cached before source statuses existed: derive from what is present.
  const counts = new Map<string, number>();
  for (const source of data.evidence.sources) counts.set(source.provider, (counts.get(source.provider) || 0) + 1);
  return [...counts.entries()].map(([provider, count]) => ({
    provider: provider as SourceStatus["provider"],
    status: "found" as const,
    count,
  }));
}

function ReportView({ data }: { data: ReportResponse }) {
  const { identity, sources, resolvedFromFood } = data.evidence;
  const { report } = data;
  const foodSources = sources.filter((source) => source.provider === "USDA");
  const [copied, setCopied] = useState(false);

  async function copyShareLink() {
    if (!data.cacheKey) return;
    const url = `${window.location.origin}${window.location.pathname}?report=${encodeURIComponent(data.cacheKey)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this report link:", url);
    }
  }

  const properties: Array<[string, string]> = [
    ["Formula", identity.molecularFormula || "—"],
    ["Molecular weight", identity.molecularWeight ? `${identity.molecularWeight} g/mol` : "—"],
    ["PubChem CID", String(identity.cid)],
    ...(identity.casNumber ? [["CAS", identity.casNumber] as [string, string]] : []),
    ...(identity.eNumber ? [["E-number", identity.eNumber] as [string, string]] : []),
    ...(identity.xLogP !== undefined ? [["XLogP (fat/water)", String(identity.xLogP)] as [string, string]] : []),
    ...(identity.tpsa !== undefined ? [["TPSA", `${identity.tpsa} Å²`] as [string, string]] : []),
    ...(identity.hBondDonorCount !== undefined
      ? [["H-bond donors / acceptors", `${identity.hBondDonorCount} / ${identity.hBondAcceptorCount ?? "—"}`] as [string, string]]
      : []),
    ...(identity.rotatableBondCount !== undefined
      ? [["Rotatable bonds", String(identity.rotatableBondCount)] as [string, string]]
      : []),
  ];

  return <section className="report">
    <div className="report-head">
      <div>
        <p className="eyebrow">Research dossier{data.cached ? " · reopened from your history, free" : ""}</p>
        <h2>{report.title}</h2>
        {resolvedFromFood && <p className="resolved-from">Resolved from {resolvedFromFood} to {identity.title}</p>}
        <p className="lede">{report.plainLanguageSummary}</p>
        {identity.synonyms.length > 0 && (
          <div className="synonyms">
            <span>Also known as</span>
            {identity.synonyms.map((synonym) => <em key={synonym}>{synonym}</em>)}
          </div>
        )}
        {data.cacheKey && (
          <button className="share-link" onClick={() => void copyShareLink()}>
            {copied ? "Link copied ✓" : "Copy share link"}
          </button>
        )}
      </div>
      <div className="identity-card">
        {identity.structureImageUrl
          // PubChem serves the 2D structure diagram directly by CID.
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={identity.structureImageUrl} alt={`2D chemical structure of ${identity.title}`} width={260} height={260} />
          : <div className="formula"><span>{identity.molecularFormula || "Formula unavailable"}</span></div>}
        <dl className="properties">
          {properties.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
        {identity.ghs && (identity.ghs.hazardStatements.length > 0 || identity.ghs.signalWord) && (
          <div className="ghs">
            <p>
              <b>GHS hazard classification</b>
              {identity.ghs.signalWord ? ` · ${identity.ghs.signalWord}` : ""}
              {identity.ghs.pictograms.length > 0 ? ` · ${identity.ghs.pictograms.join(", ")}` : ""}
            </p>
            <ul>{identity.ghs.hazardStatements.map((statement) => <li key={statement}>{statement}</li>)}</ul>
            <small>Handling hazard for the concentrated substance — not a measure of dietary risk at food doses.</small>
          </div>
        )}
      </div>
    </div>

    <div className="verdict"><span>Evidence signal</span><b>{report.evidenceVerdict}</b><p>Based on {sources.length} retrieved records. This rating describes the supplied evidence, not safety.</p></div>

    <div className="source-status" aria-label="Evidence source coverage">
      {sourceStatuses(data).map((status) => (
        <span key={status.provider} className={`source-chip ${status.status}`}>
          {status.provider}
          {status.status === "found" ? ` · ${status.count}` : status.status === "no-match" ? " · no match" : " · unavailable"}
        </span>
      ))}
    </div>

    {data.evidence.dose && <DoseCalculator dose={data.evidence.dose} />}

    <div className="section-list">
      <p className="eyebrow">From intake to elimination</p>
      {report.intakeTimeline.map((stage, index) => <StageArticle key={`${stage.heading}-${index}`} stage={stage} index={index} />)}
    </div>

    <div className="split">
      <EffectPanel title="Short-term effects" section={report.shortTermEffects} />
      <EffectPanel title="Long-term effects" section={report.longTermEffects} />
    </div>

    {report.reactions.length > 0 && <div className="section-list">
      <p className="eyebrow">Biochemical reactions</p>
      {report.reactions.map((reaction, index) => <ReactionArticle key={index} reaction={reaction} index={index} />)}
    </div>}

    <div className="section-list">{report.sections.map((section, index) => <article key={`${section.heading}-${index}`}><div className="number">{String(index + 1).padStart(2, "0")}</div><div><h3>{section.heading}</h3><p>{section.summary}</p><ul>{section.details.map((detail) => <li key={detail}>{detail}</li>)}</ul><Citations citations={section.citations} /></div></article>)}</div>

    <div className="split"><div><p className="eyebrow">Practical context</p><ul>{report.practicalContext.map((item) => <li key={item}>{item}</li>)}</ul></div><div><p className="eyebrow">Uncertainty</p><ul>{report.keyUncertainties.map((item) => <li key={item}>{item}</li>)}</ul></div></div>

    {foodSources.length > 0 && <div className="sources"><p className="eyebrow">Food occurrence (USDA)</p>{foodSources.map((source) => <EvidenceLink key={source.id} source={source} />)}</div>}

    <div className="sources"><p className="eyebrow">Evidence ledger</p>{sources.filter((source) => source.provider !== "USDA").map((source) => <EvidenceLink key={source.id} source={source} />)}</div>
    <p className="disclaimer">{report.disclaimer}</p>
  </section>;
}

function Citations({ citations }: { citations: string[] }) {
  if (citations.length === 0) return null;
  return (
    <div className="citations">
      {citations.map((citation) => (
        <a key={citation} href={`#source-${citation}`} title={`Jump to source ${citation}`}>[{citation}]</a>
      ))}
    </div>
  );
}

function StageArticle({ stage, index }: { stage: ReportSection; index: number }) {
  return <article><div className="number">{String(index + 1).padStart(2, "0")}</div><div><h3>{stage.heading}</h3><p>{stage.summary}</p><ul>{stage.details.map((detail) => <li key={detail}>{detail}</li>)}</ul><Citations citations={stage.citations} /></div></article>;
}

function EffectPanel({ title, section }: { title: string; section: ReportSection }) {
  return <div><p className="eyebrow">{title}</p><h3>{section.heading}</h3><p>{section.summary}</p><ul>{section.details.map((detail) => <li key={detail}>{detail}</li>)}</ul><Citations citations={section.citations} /></div>;
}

function ReactionArticle({ reaction, index }: { reaction: ReactionEntry; index: number }) {
  return <article><div className="number">{String(index + 1).padStart(2, "0")}</div><div><h3>{reaction.summary}</h3><p><b>Reactants:</b> {reaction.reactants.join(", ") || "Not specified"}</p><p><b>Products:</b> {reaction.products.join(", ") || "Not specified"}</p>{reaction.enzymes && reaction.enzymes.length > 0 && <p><b>Enzymes / catalysts:</b> {reaction.enzymes.join(", ")}</p>}<Citations citations={reaction.citations} /></div></article>;
}

function EvidenceLink({ source }: { source: EvidenceSource }) {
  return (
    <article className="source-card" id={`source-${source.id}`}>
      <a href={source.url} target="_blank" rel="noreferrer"><b>[{source.id}] {source.title}</b></a>
      <span>{source.provider}{source.year ? ` · ${source.year}` : ""}{source.authors ? ` · ${source.authors}` : ""}</span>
      {source.excerpt && (
        <details>
          <summary>Evidence excerpt</summary>
          <p>{source.excerpt}</p>
        </details>
      )}
    </article>
  );
}

function DoseCalculator({ dose }: { dose: DoseAssessment }) {
  const [referenceIndex, setReferenceIndex] = useState(0);
  const [bodyWeight, setBodyWeight] = useState(60);
  const [mode, setMode] = useState<"portion" | "concentration">("portion");
  const [portionMg, setPortionMg] = useState(100);
  const [concentration, setConcentration] = useState(50);
  const [portionGrams, setPortionGrams] = useState(330);

  const reference = dose.references[Math.min(referenceIndex, dose.references.length - 1)];
  const budget = dailyBudgetMg(reference, bodyWeight);
  const intake = mode === "portion" ? Math.max(0, portionMg || 0) : intakeMg(concentration || 0, portionGrams || 0);
  const percent = budget ? percentOfBudget(intake, budget) : null;
  const band = percent !== null ? doseBand(percent) : null;

  return (
    <section className="dose-calculator" aria-label="Dose calculator">
      <p className="eyebrow">Dose calculator · EFSA OpenFoodTox</p>
      <h3>How much is a lot, for you?</h3>
      <p className="dose-intro">
        EFSA set a {DOSE_KIND_LABELS[reference.kind].toLowerCase()} of{" "}
        <b>{reference.value} {reference.unit}</b>
        {reference.population ? ` for ${reference.population}` : ""}
        {reference.year ? ` (${reference.year})` : ""}. That is a lifetime daily average with
        safety factors built in — not a line between safe and harmful.
      </p>

      {dose.references.length > 1 && (
        <label className="dose-field">
          Guidance value
          <select value={referenceIndex} onChange={(event) => setReferenceIndex(Number(event.target.value))}>
            {dose.references.map((entry, index) => (
              <option key={`${entry.kind}-${entry.value}-${entry.unit}-${entry.population}-${entry.year}-${index}`} value={index}>
                {entry.kind} {entry.value} {entry.unit}
                {entry.population ? ` · ${entry.population}` : ""}
                {entry.year ? ` · ${entry.year}` : ""}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="dose-grid">
        <label className="dose-field">
          Your body weight (kg)
          <input type="number" min={5} max={300} value={bodyWeight}
            onChange={(event) => setBodyWeight(Number(event.target.value))} />
        </label>
        <div className="dose-field">
          <span>Intake from</span>
          <div className="dose-mode">
            <button type="button" className={mode === "portion" ? "active" : ""} onClick={() => setMode("portion")}>
              Amount in portion
            </button>
            <button type="button" className={mode === "concentration" ? "active" : ""} onClick={() => setMode("concentration")}>
              Concentration × portion
            </button>
          </div>
        </div>
        {mode === "portion" ? (
          <label className="dose-field">
            Amount in your portion (mg)
            <input type="number" min={0} value={portionMg}
              onChange={(event) => setPortionMg(Number(event.target.value))} />
          </label>
        ) : (
          <>
            <label className="dose-field">
              Concentration (mg per 100 g)
              <input type="number" min={0} value={concentration}
                onChange={(event) => setConcentration(Number(event.target.value))} />
            </label>
            <label className="dose-field">
              Portion size (g)
              <input type="number" min={0} value={portionGrams}
                onChange={(event) => setPortionGrams(Number(event.target.value))} />
            </label>
          </>
        )}
      </div>

      {budget !== null && percent !== null && band ? (
        <div className="dose-result">
          <div className="dose-numbers">
            <div><span>Your daily budget</span><b>{formatMg(budget)}</b></div>
            <div><span>This portion</span><b>{formatMg(intake)}</b></div>
            <div><span>Share of budget</span><b>{percent < 1 ? percent.toFixed(2) : percent.toFixed(0)}%</b></div>
          </div>
          <div className="dose-gauge" role="img" aria-label={`${percent.toFixed(0)} percent of the daily ${reference.kind}`}>
            <div className={`dose-gauge-fill ${band}`} style={{ width: `${Math.min(percent, 100)}%` }} />
          </div>
          <p className="dose-message">{doseBandMessage(band, reference.kind)}</p>
        </div>
      ) : (
        <p className="dose-message">Enter a body weight to see your daily budget.</p>
      )}

      <p className="dose-source">
        Source: EFSA OpenFoodTox 3.0 (CC BY-ND 4.0)
        {reference.sourceTitle ? <> · {reference.sourceTitle}</> : null}
        {reference.sourceUrl ? <> · <a href={reference.sourceUrl} target="_blank" rel="noreferrer">EFSA opinion</a></> : null}
        . Values are for the substance as assessed by EFSA; check the opinion for scope and group ADIs.
      </p>
    </section>
  );
}
