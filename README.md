# Molecular Table

An evidence-led food chemical research app. It resolves a compound through PubChem, retrieves relevant literature from Europe PMC and EFSA Journal metadata through Crossref, includes pathway and reaction data from Reactome, includes WHO/EU daily intake reference values, includes a human-readable Examine.com search reference, then asks DeepSeek to build a citation-linked causal report.

## Setup

1. Copy `.env.example` to `.env.local`.
2. Add your PostgreSQL connection string to `DATABASE_URL`.
3. Set a strong random `JWT_SECRET` (at least 32 characters).
4. Add your DeepSeek API key to `DEEPSEEK_API_KEY`, USDA key to `USDA_API_KEY`, and EPA CompTox key to `CTX_API_KEY`.
5. Optionally set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to create an admin account on first request.
6. Optional but recommended: load EFSA OpenFoodTox dose reference values with `npm run ingest:openfoodtox` (downloads the OFT3.0 export from Zenodo and fills the `dose_references` table; `-- --dry-run` previews, `-- --file ./OFT3.0.xlsx` uses a local copy). Without it, reports simply omit the dose calculator and show OpenFoodTox as unavailable.
7. Run `npm run dev` and open `http://localhost:3000`.

## Self-hosting with Docker (Ubuntu server)

The app ships as a multi-stage Docker image (Next.js standalone output, non-root) plus a Compose file with PostgreSQL:

```bash
# On the server, with Docker + Compose plugin installed:
git clone https://github.com/Anudeep28/gutfeeling.git
cd gutfeeling
cp .env.example .env
nano .env            # set POSTGRES_PASSWORD, JWT_SECRET, ADMIN_*, DEEPSEEK_API_KEY, ...
docker compose up -d --build
docker compose --profile tools run --rm ingest   # once: EFSA OpenFoodTox dose data
```

The app is then at `http://<server>:3000` (change with `APP_PORT` in `.env`). The database schema is created automatically on first request, Postgres data persists in the `pgdata` volume, and Postgres itself is not exposed outside the Compose network.

Updating later:

```bash
git pull
docker compose up -d --build
```

Useful commands: `docker compose logs -f app`, `docker compose ps`, and a database backup with `docker compose exec db pg_dump -U molecular molecular_table > backup.sql`.

For public use, put a reverse proxy with HTTPS in front (for example Caddy: `your-domain { reverse_proxy localhost:3000 }`). HTTPS is also required for camera barcode scanning outside localhost.

## Authentication & usage limits

- Users must register or sign in to search.
- Each user is limited to 15 successful **new** searches per UTC day.
- Generated reports are cached in PostgreSQL (`report_cache`). Repeating a search, reopening a report from History, or opening a shared `?report=` link serves the cached report instantly, does not re-call the evidence APIs or DeepSeek, and does not count toward the limit.
- Searches that fail because evidence cannot be found (e.g., unknown chemical) are logged but do not count toward the limit.
- Admins can view registered users and their search history at `/admin`.

## Commands

- `npm run dev` — local development
- `npm test` — unit tests
- `npm run test:coverage` — coverage report
- `npm run lint` — ESLint
- `npm run build` — production build
- `npm run ingest:openfoodtox` — (re)load EFSA OpenFoodTox ADI/TDI/UL/ARfD values into PostgreSQL

## Evidence model

- **PubChem:** identity, formula, molecular weight, 2D structure image, synonyms, CAS/E-number (from synonyms), XLogP/TPSA/H-bond counts, GHS hazard classification (PUG View), and compound descriptions. Search accepts names, E-numbers and CAS numbers, with PubChem autocomplete suggestions.
- **Europe PMC:** abstracts for metabolism, toxicology, pharmacokinetics, and nutrition research.
- **EFSA Journal:** discoverable publication metadata returned by Crossref.
- **USDA FoodData Central:** real food occurrence, portion context, and nutrient profiles for nutrients and common food chemicals; gracefully skipped when no food match exists.
- **KEGG:** curated biochemical reactions, substrates, products, and enzyme annotations mapped from the PubChem CID; gracefully skipped when no pathway/reaction match exists.
- **Reactome:** curated human biological pathways and reactions via the Content Service search API; gracefully skipped when no match exists; no API key required.
- **EPA CompTox / DSSTox:** toxicity values, product-use categories, and production-volume exposure indicators via the CTX APIs; requires `CTX_API_KEY` and is gracefully skipped when unavailable.
- **WHO/EU DRI:** adult daily intake reference values (RDA/AI and upper limits) for common vitamins, minerals, and macronutrients; skipped when the queried chemical is not a covered nutrient.
- **Examine.com:** human-readable search reference for supplement evidence, dosage, and safety. No structured data is fetched because Examine.com does not offer a public API.
- **DeepSeek:** synthesis only. The prompt requires claims to cite retrieved source IDs and to distinguish established evidence from mechanistic inference.

When OpenFoodTox data is ingested and the compound matches (by CAS number, E-number, or exact name/alias), the report includes a **dose calculator**: EFSA's health-based guidance value (ADI/TDI/TWI/UL/ARfD) becomes a daily budget for the reader's body weight, and a portion amount — or concentration × portion size — is shown as a percentage of that budget, framed as a lifetime daily average rather than a safe/harmful line. OpenFoodTox is published under CC BY-ND 4.0, so transformed records are stored only in the app's database and never committed to this repository; attribution is shown with every value.

The **Packaged product** tab looks up products in Open Food Facts by barcode (typed, shared via `?barcode=…`, or scanned with the camera where the browser supports `BarcodeDetector`) or by name, with products sold in India listed first. The product card shows Nutri-Score, NOVA group, allergens, ingredients and nutrition per 100 g; tapping an additive chip (E635, E322, …) builds that additive's evidence report. Product lookups do not count against the daily report limit and are cached for 30 days in `product_cache` to respect the Open Food Facts rate limits (~15 product reads/min/IP; an identifying User-Agent is sent, overridable with `OPENFOODFACTS_USER_AGENT`). Product data is crowdsourced under the Open Database License (ODbL) with attribution and a link back in the UI.

An **Evidence quality** panel shows what kind of evidence sits behind the report: Europe PMC papers tagged by study type (systematic review, randomised trial, human, animal, in vitro, review) as a mix bar, registered human trials from ClinicalTrials.gov (total / completed / recruiting, with recent examples), and measured in-vitro bioactivity from ChEMBL (most-measured targets with median IC50/Ki/EC50/Kd potency). Wording keeps the distinctions explicit: trial registration is not efficacy, and potency in a dish is not an effect at dietary doses. ChEMBL data is CC BY-SA 3.0 with attribution in the panel.

Report caching is canonicalised by PubChem CID for compound searches, so synonyms, CAS numbers and E-numbers of the same compound share one cached report instead of regenerating; nutrient-from-food reports keep their food context and stay keyed separately. Cached reports are refreshed after 90 days on the next search (counting as a new search); if the daily limit is already reached, the stale copy is served with a note rather than an error.

Reports can be shared beyond a link: **Download share card (PNG)** renders a 1080×1350 card (title, evidence verdict, summary in the selected English/मराठी language, key facts, and the not-medical-advice caution) entirely in the browser, and **Print / save PDF** prints a clean report-only layout.

Every new report also carries a **Marathi plain-language summary** (Devanagari), generated in the same model call and cached with the report, with an English/मराठी toggle above the summary. Older cached reports simply show English. Any two reports in History can be **compared side by side** (verdict, identity, EFSA guidance value, human trials, evidence mix, bioactivity) — descriptive only, no winner or score, and free since it reads from the cache.

The report header shows an identity card (structure, properties, synonyms, GHS handling hazards), per-source coverage chips (found / no match / unavailable, so a missing API key is not mistaken for missing data), and citations that jump to the source excerpt in the evidence ledger. Users get a bookmarkable History of their reports and a copyable share link per report.

This is a research and education tool, not a diagnostic system or a substitute for professional medical advice. Source availability and abstract-only retrieval limit what the report can establish.

Our sources of data
| Source                                | Data                                      | Cost                  |
| ---------------------------------------| -------------------------------------------| -----------------------|
| PubChem (already used)                | Identity, formula, synonyms, descriptions | Free                  |
| Europe PMC (already used)             | Literature abstracts                      | Free                  |
| Crossref/EFSA (already used)          | EFSA assessments                          | Free                  |
| USDA FDC (key ready)                  | Food occurrence, portions, nutrients      | Free with key         |
| KEGG                                  | Pathways, reactions, enzymes              | Free for academic use |
| Examine.com                           | Supplement reference link (search)        | Free (no public API)  |
| HMDB                                  | Human metabolite data                     | Free                  |
| Comptox / EPA DSSTox                  | Toxicity, exposure                        | Free                  |
| Food additives DBs (FDA EAFUS, JECFA) | Regulatory status                         | Free                  |
| Reactome                              | Human biological pathways and reactions   | Free                  |
| WHO/EU DRI                            | Adult daily intake references             | Free                  |


| Source               | Programmatic access                    | Account / API key needed?                                                                   | Notes                                                                                      |
| ----------------------| ----------------------------------------| ---------------------------------------------------------------------------------------------| --------------------------------------------------------------------------------------------|
| KEGG                 | REST API (rest.kegg.jp)                | No key, but academic/non-commercial terms                                                   | Already implemented in the app                                                             |
| Reactome             | Content Service REST API               | No — free, no authentication, OpenAPI docs                                                  | Implemented in the app                                                                     |
| FDA EAFUS            | openFDA API or downloadable data files | Recommended — free API key from openFDA; technically works without one at lower rate limits | Food-additive regulatory listings                                                          |
| EPA CompTox / DSSTox | CTX REST API                           | Yes — free, but you must email ccte_api@epa.gov to request a key                            | Toxicity/exposure data                                                                     |
| HMDB                 | XML endpoints / API                    | Yes — must email the HMDB team to request API access; also behind Cloudflare                | Human metabolite data                                                                      |
| JECFA                | No public API                          | N/A                                                                                         | Portal only; would require scraping or relying on third-party scraped data (not advisable) |