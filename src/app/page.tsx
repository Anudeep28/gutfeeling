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
import { isBarcode, type ProductDetail, type ProductSummary } from "@/lib/research/openfoodfacts";
import {
  evidenceMix,
  formatPchembl,
  STUDY_TYPE_LABELS,
  type BioactivitySummary,
  type StudyType,
  type TrialSummary,
} from "@/lib/research/evidence-quality";
import { compareRows } from "@/lib/research/compare";
import { shareCardContent, shareCardFileName, wrapText } from "@/lib/research/share-card";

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
  const [viewMode, setViewMode] = useState<"molecule" | "product">("molecule");
  const [productQuery, setProductQuery] = useState("");
  const [productResults, setProductResults] = useState<ProductSummary[]>([]);
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [productLoading, setProductLoading] = useState(false);
  const [productError, setProductError] = useState("");
  const [compareSelection, setCompareSelection] = useState<string[]>([]);
  const [compareReports, setCompareReports] = useState<[ReportResponse, ReportResponse] | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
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
        const params = new URLSearchParams(window.location.search);
        const shared = params.get("report");
        if (shared) void openCachedReport(shared);
        const sharedBarcode = params.get("barcode");
        if (sharedBarcode && isBarcode(sharedBarcode)) {
          setViewMode("product");
          setProductQuery(sharedBarcode);
          void lookupProduct(sharedBarcode);
        }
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

  async function lookupProduct(barcode: string) {
    setProductLoading(true);
    setProductError("");
    setProductResults([]);
    try {
      const response = await fetch(`/api/products?barcode=${encodeURIComponent(barcode)}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || "Product lookup failed.");
      setProduct(payload.data.product as ProductDetail);
    } catch (lookupError) {
      setProduct(null);
      setProductError(lookupError instanceof Error ? lookupError.message : "Product lookup failed.");
    } finally {
      setProductLoading(false);
    }
  }

  async function searchProductNames(queryText: string) {
    setProductLoading(true);
    setProductError("");
    setProduct(null);
    try {
      const response = await fetch(`/api/products?q=${encodeURIComponent(queryText)}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || "Product search failed.");
      const products = (payload.data.products || []) as ProductSummary[];
      setProductResults(products);
      if (products.length === 0) {
        setProductError("No packaged products matched that name in Open Food Facts. Try the barcode from the pack.");
      }
    } catch (searchError) {
      setProductResults([]);
      setProductError(searchError instanceof Error ? searchError.message : "Product search failed.");
    } finally {
      setProductLoading(false);
    }
  }

  function productSearch(event: FormEvent) {
    event.preventDefault();
    const queryText = productQuery.trim();
    if (!queryText) return;
    if (isBarcode(queryText)) void lookupProduct(queryText);
    else void searchProductNames(queryText);
  }

  function openAdditive(code: string) {
    setViewMode("molecule");
    setChemical(code);
    setSelection(null);
    void requestResearch(undefined, true, code);
  }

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

  function toggleCompareSelection(cacheKey: string) {
    setCompareSelection((selected) =>
      selected.includes(cacheKey)
        ? selected.filter((key) => key !== cacheKey)
        : [...selected.slice(-1), cacheKey],
    );
  }

  async function runCompare() {
    if (compareSelection.length !== 2) return;
    setCompareLoading(true);
    setError("");
    try {
      const reports = await Promise.all(
        compareSelection.map(async (cacheKey) => {
          const response = await fetch(`/api/reports/history?cacheKey=${encodeURIComponent(cacheKey)}`);
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.error?.message || "Could not load a report to compare.");
          return payload.data as ReportResponse;
        }),
      );
      setCompareReports([reports[0], reports[1]]);
      setResult(null);
      setSelection(null);
    } catch (compareError) {
      setError(compareError instanceof Error ? compareError.message : "Compare failed.");
    } finally {
      setCompareLoading(false);
    }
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
        <p className="intro">Enter a food, nutrient, chemical, E-number (E322) or CAS number (58-08-2) — or look up a packaged product by barcode and tap any additive on its label. Repeat searches reopen instantly and do not count against your daily limit.</p>
        <div className="view-tabs" role="tablist" aria-label="Search mode">
          <button type="button" role="tab" aria-selected={viewMode === "molecule"} className={viewMode === "molecule" ? "active" : ""} onClick={() => setViewMode("molecule")}>Molecule / food</button>
          <button type="button" role="tab" aria-selected={viewMode === "product"} className={viewMode === "product" ? "active" : ""} onClick={() => setViewMode("product")}>Packaged product</button>
        </div>
        {viewMode === "product" ? (
          <form onSubmit={productSearch}>
            <label htmlFor="product">Barcode or product name</label>
            <div className="search">
              <input
                id="product"
                value={productQuery}
                onChange={(event) => setProductQuery(event.target.value)}
                placeholder="e.g. 8901058022193 or Maggi noodles"
                maxLength={80}
                autoComplete="off"
                inputMode="search"
              />
              <button disabled={productLoading}>{productLoading ? "Looking up…" : "Look up product →"}</button>
            </div>
            <BarcodeScanner onDetected={(barcode) => { setProductQuery(barcode); void lookupProduct(barcode); }} />
            <p className="product-note">Product data from Open Food Facts (crowdsourced, ODbL). Lookups are free and do not count against your daily report limit — a report starts when you tap an additive.</p>
            {productError && <p className="error" role="alert">{productError}</p>}
          </form>
        ) : (
        <>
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
        </>)}
      </section>

      {viewMode === "product" && productResults.length > 0 && !product && (
        <section className="product-results" aria-label="Product search results">
          <p className="eyebrow">Open Food Facts matches</p>
          <div className="product-list">
            {productResults.map((entry) => (
              <button key={entry.barcode} className="product-row" onClick={() => { setProductQuery(entry.barcode); void lookupProduct(entry.barcode); }}>
                {entry.imageUrl ? <img src={entry.imageUrl} alt="" width={54} height={54} loading="lazy" /> : <span className="product-thumb-empty" />}
                <span className="product-row-main">
                  <b>{entry.name}</b>
                  <small>{[entry.brands, entry.quantity, entry.countries.includes("india") ? "India" : entry.countries[0]].filter(Boolean).join(" · ")}</small>
                </span>
                <span className="product-row-badges">
                  {entry.nutriScore && <i className={`nutriscore grade-${entry.nutriScore.toLowerCase()}`}>{entry.nutriScore}</i>}
                  {entry.novaGroup && <i className="nova">NOVA {entry.novaGroup}</i>}
                  {entry.additives.length > 0 && <i className="additive-count">{entry.additives.length} additives</i>}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {viewMode === "product" && product && (
        <ProductCard product={product} onAdditive={openAdditive} />
      )}

      {history.length > 0 && !loading && (
        <section className="history" id="history">
          <p className="eyebrow">Your reports</p>
          <h2>Reopen free, any time.</h2>
          <p className="history-compare-hint">Tick “Compare” on any two reports to see them side by side — free, from your history.</p>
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
                  className={compareSelection.includes(entry.cacheKey) ? "compare-toggle active" : "compare-toggle"}
                  aria-pressed={compareSelection.includes(entry.cacheKey)}
                  onClick={() => toggleCompareSelection(entry.cacheKey)}
                >
                  {compareSelection.includes(entry.cacheKey) ? "✓ Compare" : "Compare"}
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
          {compareSelection.length === 2 && (
            <button className="compare-run" disabled={compareLoading} onClick={() => void runCompare()}>
              {compareLoading ? "Loading…" : "Compare selected reports →"}
            </button>
          )}
        </section>
      )}

      {compareReports && !loading && (
        <CompareView reports={compareReports} onClose={() => setCompareReports(null)} />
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
        <div>Built by Eneru · Powered by PubChem, Europe PMC, EFSA, USDA FoodData Central, KEGG, Reactome, WHO/EU DRI, Examine.com, Open Food Facts, and DeepSeek</div>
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
  const [summaryLanguage, setSummaryLanguage] = useState<"en" | "mr">("en");

  function downloadShareCard() {
    const card = shareCardContent(data, summaryLanguage);
    const width = 1080;
    const height = 1350;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#f6f1e7";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "#17231d";
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, width - 72, height - 72);
    const left = 84;
    const maxWidth = width - left * 2;
    let y = 150;
    ctx.fillStyle = "#5c6b62";
    ctx.font = "600 30px 'DM Mono', monospace";
    ctx.fillText("MOLECULAR TABLE", left, y);
    y += 96;
    ctx.fillStyle = "#17231d";
    ctx.font = "700 76px Georgia, serif";
    for (const line of wrapText(card.title, 22)) { ctx.fillText(line, left, y); y += 88; }
    y += 6;
    ctx.font = "600 34px 'DM Mono', monospace";
    ctx.fillStyle = "#8a5a13";
    ctx.fillText(card.verdict.toUpperCase(), left, y);
    y += 72;
    ctx.fillStyle = "#17231d";
    ctx.font = "40px Georgia, serif";
    for (const line of wrapText(card.summary, 42).slice(0, 10)) { ctx.fillText(line, left, y); y += 56; }
    y += 36;
    ctx.strokeStyle = "#c9bfa8";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(width - left, y); ctx.stroke();
    y += 64;
    ctx.font = "34px 'DM Mono', monospace";
    ctx.fillStyle = "#33413a";
    for (const fact of card.facts.slice(0, 6)) {
      for (const line of wrapText(fact, 48)) { ctx.fillText(line, left, y); y += 48; }
    }
    ctx.font = "28px Georgia, serif";
    ctx.fillStyle = "#5c6b62";
    let footerY = height - 170;
    for (const line of wrapText(card.footer, 58)) { ctx.fillText(line, left, footerY); footerY += 40; }
    void maxWidth;
    const link = document.createElement("a");
    link.download = shareCardFileName(data);
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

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
        <p className="eyebrow">Research dossier{data.cached ? " · reopened from your history, free" : ""}{data.stale ? " · cached copy, refresh due on your next new search" : ""}</p>
        <h2>{report.title}</h2>
        {resolvedFromFood && <p className="resolved-from">Resolved from {resolvedFromFood} to {identity.title}</p>}
        {report.marathiSummary && (
          <div className="summary-language" role="tablist" aria-label="Summary language">
            <button type="button" role="tab" aria-selected={summaryLanguage === "en"} className={summaryLanguage === "en" ? "active" : ""} onClick={() => setSummaryLanguage("en")}>English</button>
            <button type="button" role="tab" aria-selected={summaryLanguage === "mr"} className={summaryLanguage === "mr" ? "active" : ""} onClick={() => setSummaryLanguage("mr")}>मराठी</button>
          </div>
        )}
        <p className="lede" lang={summaryLanguage === "mr" && report.marathiSummary ? "mr" : "en"}>
          {summaryLanguage === "mr" && report.marathiSummary ? report.marathiSummary : report.plainLanguageSummary}
        </p>
        {identity.synonyms.length > 0 && (
          <div className="synonyms">
            <span>Also known as</span>
            {identity.synonyms.map((synonym) => <em key={synonym}>{synonym}</em>)}
          </div>
        )}
        <div className="report-actions">
          {data.cacheKey && (
            <button className="share-link" onClick={() => void copyShareLink()}>
              {copied ? "Link copied ✓" : "Copy share link"}
            </button>
          )}
          <button className="share-link" onClick={downloadShareCard}>
            Download share card (PNG)
          </button>
          <button className="share-link" onClick={() => window.print()}>
            Print / save PDF
          </button>
        </div>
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

    <EvidenceQuality data={data} />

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
      <span>{source.provider}{source.year ? ` · ${source.year}` : ""}{source.studyType ? ` · ${STUDY_TYPE_LABELS[source.studyType]}` : ""}{source.authors ? ` · ${source.authors}` : ""}</span>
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

function ProductCard({ product, onAdditive }: { product: ProductDetail; onAdditive: (code: string) => void }) {
  const nutrients: Array<[string, number | undefined, string]> = [
    ["Energy", product.nutrientsPer100g.energyKcal, "kcal"],
    ["Fat", product.nutrientsPer100g.fat, "g"],
    ["Saturated fat", product.nutrientsPer100g.saturatedFat, "g"],
    ["Carbohydrates", product.nutrientsPer100g.carbohydrates, "g"],
    ["Sugars", product.nutrientsPer100g.sugars, "g"],
    ["Fibre", product.nutrientsPer100g.fiber, "g"],
    ["Protein", product.nutrientsPer100g.proteins, "g"],
    ["Salt", product.nutrientsPer100g.salt, "g"],
  ];
  const shownNutrients = nutrients.filter(([, value]) => value !== undefined);
  return (
    <section className="product-card" aria-label={`Product ${product.name}`}>
      <div className="product-head">
        {product.imageUrl && <img src={product.imageUrl} alt={product.name} width={120} height={120} />}
        <div>
          <p className="eyebrow">Packaged product · {product.barcode}</p>
          <h2>{product.name}</h2>
          <p className="product-meta">
            {[product.brands, product.quantity, product.servingSize ? `serving ${product.servingSize}` : undefined,
              product.countries.includes("india") ? "Sold in India" : undefined].filter(Boolean).join(" · ")}
          </p>
          <div className="product-badges">
            {product.nutriScore && <span className={`nutriscore big grade-${product.nutriScore.toLowerCase()}`}>Nutri-Score {product.nutriScore}</span>}
            {product.novaGroup && <span className="nova big">NOVA {product.novaGroup}{product.novaGroup === 4 ? " · ultra-processed" : ""}</span>}
            {product.allergens.length > 0 && <span className="allergens">Allergens: {product.allergens.join(", ")}</span>}
          </div>
        </div>
      </div>

      <div className="product-additives">
        <h3>Additives on this label</h3>
        {product.additives.length > 0 ? (
          <>
            <p>Tap one to build its evidence report — identity, literature, EFSA guidance value and dose calculator included.</p>
            <div className="additive-chips">
              {product.additives.map((additive) => (
                <button key={additive.code} onClick={() => onAdditive(additive.code)}>
                  <b>{additive.code}</b>{additive.name ? <span>{additive.name}</span> : null}
                </button>
              ))}
            </div>
          </>
        ) : (
          <p>No additives are recorded for this product in Open Food Facts. That can mean none are used, or the label has not been fully transcribed — check the pack.</p>
        )}
      </div>

      {product.ingredientsText && (
        <div className="product-ingredients">
          <h3>Ingredients</h3>
          <p>{product.ingredientsText}</p>
        </div>
      )}

      {shownNutrients.length > 0 && (
        <div className="product-nutrients">
          <h3>Nutrition per 100 g</h3>
          <div className="nutrient-table">
            {shownNutrients.map(([label, value, unit]) => (
              <div key={label}><span>{label}</span><b>{value} {unit}</b></div>
            ))}
          </div>
        </div>
      )}

      <p className="product-source">
        Data: <a href={product.url} target="_blank" rel="noreferrer">Open Food Facts</a> (Open Database License).
        Crowdsourced from product labels — formulations change, so the pack in your hand wins over this page.
        Nutri-Score and NOVA describe the whole product, not any single additive.
      </p>
    </section>
  );
}

function BarcodeScanner({ onDetected }: { onDetected: (barcode: string) => void }) {
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setScanning(false);
  }, []);

  useEffect(() => stop, [stop]);

  async function start() {
    setScanError("");
    const Detector = (window as unknown as { BarcodeDetector?: new (options?: object) => { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setScanError("Camera barcode scanning is not supported in this browser. Type the barcode from the pack instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setScanning(true);
      requestAnimationFrame(async () => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        const detector = new Detector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
        const tick = async () => {
          if (!streamRef.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const found = codes.map((code) => code.rawValue).find((value) => isBarcode(value));
            if (found) {
              stop();
              onDetected(found);
              return;
            }
          } catch {
            // Keep scanning; a frame without a readable code is normal.
          }
          requestAnimationFrame(() => void tick());
        };
        void tick();
      });
    } catch {
      setScanError("Camera access was blocked. Allow camera permission, or type the barcode from the pack.");
      stop();
    }
  }

  return (
    <div className="barcode-scanner">
      {!scanning ? (
        <button type="button" className="scan-button" onClick={() => void start()}>Scan barcode with camera</button>
      ) : (
        <>
          <video ref={videoRef} className="scan-video" muted playsInline aria-label="Camera preview for barcode scanning" />
          <button type="button" className="scan-button" onClick={stop}>Stop scanning</button>
        </>
      )}
      {scanError && <p className="product-note" role="status">{scanError}</p>}
    </div>
  );
}

function EvidenceQuality({ data }: { data: ReportResponse }) {
  const mix = evidenceMix(data.evidence.sources.map((source) => source.studyType));
  const mixEntries = (Object.entries(mix) as Array<[StudyType, number]>).sort((a, b) => b[1] - a[1]);
  const mixTotal = mixEntries.reduce((sum, [, count]) => sum + count, 0);
  const trials: TrialSummary | undefined = data.evidence.trials;
  const bioactivity: BioactivitySummary | undefined = data.evidence.bioactivity;
  if (mixTotal === 0 && !trials && !bioactivity) return null;

  return (
    <section className="evidence-quality" aria-label="Evidence quality">
      <p className="eyebrow">Evidence quality</p>
      <h3>What kind of evidence is this?</h3>

      {mixTotal > 0 && (
        <div className="evidence-mix">
          <div className="mix-bar" role="img" aria-label={mixEntries.map(([type, count]) => `${STUDY_TYPE_LABELS[type]}: ${count}`).join(", ")}>
            {mixEntries.map(([type, count]) => (
              <span key={type} className={`mix-segment mix-${type}`} style={{ width: `${(count / mixTotal) * 100}%` }} />
            ))}
          </div>
          <ul className="mix-legend">
            {mixEntries.map(([type, count]) => (
              <li key={type}><i className={`mix-dot mix-${type}`} />{STUDY_TYPE_LABELS[type]} · {count}</li>
            ))}
          </ul>
          <p className="evidence-note">
            Study types for the {mixTotal} literature sources in this report, tagged from publication
            types and MeSH headings. A quick orientation, not a formal quality appraisal — and a
            report built mostly on animal or cell studies should be read more cautiously than one
            built on human trials.
          </p>
        </div>
      )}

      {trials && (
        <div className="trials-panel">
          <h4>Human trials · ClinicalTrials.gov</h4>
          <div className="trial-numbers">
            <div><span>Registered trials</span><b>{trials.total}</b></div>
            <div><span>Completed</span><b>{trials.completed}</b></div>
            <div><span>Recruiting</span><b>{trials.recruiting}</b></div>
          </div>
          <ul className="trial-list">
            {trials.studies.slice(0, 4).map((study) => (
              <li key={study.nctId}>
                <a href={study.url} target="_blank" rel="noreferrer">{study.title}</a>
                <small>
                  {[study.nctId, study.status, study.phases.join(", "), study.startYear,
                    study.enrollment ? `${study.enrollment} participants` : undefined, study.sponsor]
                    .filter(Boolean).join(" · ")}
                </small>
              </li>
            ))}
          </ul>
          <p className="evidence-note">
            Registration means humans were studied in a trial naming this compound — often as a
            supplement or drug at doses far above food. It is not evidence that it works, or that
            dietary amounts are safe or unsafe.
          </p>
        </div>
      )}

      {bioactivity && (
        <div className="bioactivity-panel">
          <h4>Measured bioactivity · ChEMBL</h4>
          <p className="evidence-note">
            {bioactivity.totalActivities} laboratory activity records for {bioactivity.prefName || data.evidence.identity.title}
            {bioactivity.maxPhase ? `, which ChEMBL records as reaching clinical phase ${bioactivity.maxPhase}` : ""}.
            Most-measured targets below; potency is the median measured concentration
            (IC50/Ki/EC50/Kd) in vitro.
          </p>
          <div className="target-table">
            {bioactivity.targets.map((target) => (
              <div key={target.target}>
                <span>{target.target}</span>
                <b>≈ {formatPchembl(target.medianPchembl)}</b>
                <small>{target.standardTypes.join("/")} · {target.measurements} measurements · strongest {formatPchembl(target.bestPchembl)}</small>
              </div>
            ))}
          </div>
          <p className="evidence-note">
            Potency in a dish or on an isolated protein is not an effect in a person eating food —
            absorption, metabolism and dose decide that. Data: ChEMBL (EMBL-EBI), CC BY-SA 3.0 ·{" "}
            <a href={`https://www.ebi.ac.uk/chembl/explore/compound/${bioactivity.chemblId}`} target="_blank" rel="noreferrer">
              {bioactivity.chemblId}
            </a>
          </p>
        </div>
      )}
    </section>
  );
}

function CompareView({ reports, onClose }: { reports: [ReportResponse, ReportResponse]; onClose: () => void }) {
  const [a, b] = reports;
  const rows = compareRows(a, b);
  return (
    <section className="compare-view" aria-label="Report comparison">
      <p className="eyebrow">Compare</p>
      <h2>{a.evidence.identity.title} <span>vs</span> {b.evidence.identity.title}</h2>
      <p className="evidence-note">
        Side by side, without a winner: compounds differ in dose, use and context, so read the
        rows as orientation and open each full report before drawing conclusions.
      </p>
      <div className="compare-table" role="table" aria-label={`${a.evidence.identity.title} compared with ${b.evidence.identity.title}`}>
        <div className="compare-row compare-head" role="row">
          <span role="columnheader" />
          <b role="columnheader">{a.evidence.identity.title}</b>
          <b role="columnheader">{b.evidence.identity.title}</b>
        </div>
        {rows.map((row) => (
          <div className="compare-row" role="row" key={row.label}>
            <span role="rowheader">{row.label}</span>
            <p role="cell">{row.values[0]}</p>
            <p role="cell">{row.values[1]}</p>
          </div>
        ))}
      </div>
      <button className="compare-close" onClick={onClose}>Close comparison</button>
    </section>
  );
}
