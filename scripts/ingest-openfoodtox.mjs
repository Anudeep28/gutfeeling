#!/usr/bin/env node
/**
 * Load EFSA OpenFoodTox dose reference values into PostgreSQL.
 *
 * Usage:
 *   DATABASE_URL=postgres://... npm run ingest:openfoodtox
 *   DATABASE_URL=postgres://... npm run ingest:openfoodtox -- --file ./OFT3.0.xlsx
 *   npm run ingest:openfoodtox -- --dry-run --file ./OFT3.0.xlsx
 *
 * Without --file the OFT3.0 export is downloaded from the Zenodo record
 * (https://zenodo.org/records/19388272, CC BY-ND 4.0). The transformed
 * records live only in this app's database; they are not redistributed.
 * Re-running replaces the table contents, so it is safe to run on each new
 * OpenFoodTox release.
 */
import { readFile } from "node:fs/promises";
import { readSheet } from "read-excel-file/node";
import pg from "pg";
import { transformOpenFoodTox } from "./openfoodtox-core.mjs";

const ZENODO_RECORD_API = "https://zenodo.org/api/records/19388272";
const SHEETS = ["REF_SUB", "SUB", "FLEX_SUM.ToxRefValues", "DOSSIER", "DOSSIER_DOCS"];

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const fileIndex = args.indexOf("--file");
const localFile = fileIndex >= 0 ? args[fileIndex + 1] : null;

async function downloadWorkbook() {
  console.log(`Fetching Zenodo record metadata: ${ZENODO_RECORD_API}`);
  const recordResponse = await fetch(ZENODO_RECORD_API, { headers: { Accept: "application/json" } });
  if (!recordResponse.ok) throw new Error(`Zenodo record request failed: ${recordResponse.status}`);
  const record = await recordResponse.json();
  const file = (record.files || []).find((entry) => entry.key?.toLowerCase().endsWith(".xlsx"));
  if (!file?.links?.self) throw new Error("No .xlsx file found on the Zenodo record.");
  console.log(`Downloading ${file.key} (${Math.round((file.size || 0) / 1e6)} MB)…`);
  const response = await fetch(file.links.self);
  if (!response.ok) throw new Error(`Download failed: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function loadRecords() {
  const input = localFile ? await readFile(localFile) : await downloadWorkbook();
  const sheets = {};
  for (const name of SHEETS) {
    sheets[name] = await readSheet(input, name);
    console.log(`  ${name}: ${sheets[name].length - 1} rows`);
  }
  return transformOpenFoodTox(sheets);
}

const records = await loadRecords();
const byKind = {};
for (const record of records) byKind[record.kind] = (byKind[record.kind] || 0) + 1;
console.log(`Transformed ${records.length} dose reference records:`, byKind);
console.log(`  with CAS number: ${records.filter((r) => r.casNumber).length}`);

if (dryRun) {
  console.log("Dry run: database not touched. Sample:");
  console.log(records.slice(0, 3));
  process.exit(0);
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set. Re-run with DATABASE_URL=postgres://… or use --dry-run.");
  process.exit(1);
}

const pool = new pg.Pool({
  connectionString,
  ssl: connectionString.includes("sslmode=require") || connectionString.includes("railway")
    ? { rejectUnauthorized: false }
    : false,
});
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query(`
    CREATE TABLE IF NOT EXISTS dose_references (
      id SERIAL PRIMARY KEY,
      substance TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      aliases TEXT[] NOT NULL DEFAULT '{}',
      cas_number TEXT,
      e_number TEXT,
      kind TEXT NOT NULL,
      value DOUBLE PRECISION NOT NULL,
      unit TEXT NOT NULL,
      mg_per_kg_bw_per_day DOUBLE PRECISION,
      mg_per_day DOUBLE PRECISION,
      population TEXT,
      source_title TEXT,
      source_url TEXT,
      year INTEGER,
      ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_dose_references_cas ON dose_references(cas_number);
    CREATE INDEX IF NOT EXISTS idx_dose_references_name ON dose_references(normalized_name);
    CREATE INDEX IF NOT EXISTS idx_dose_references_enumber ON dose_references(e_number);
  `);
  await client.query("DELETE FROM dose_references");
  const BATCH = 200;
  for (let start = 0; start < records.length; start += BATCH) {
    const batch = records.slice(start, start + BATCH);
    const values = [];
    const placeholders = batch.map((record, index) => {
      const base = index * 14;
      values.push(
        record.substance,
        record.normalizedName,
        record.aliases,
        record.casNumber || null,
        record.eNumber || null,
        record.kind,
        record.value,
        record.unit,
        record.mgPerKgBwPerDay ?? null,
        record.mgPerDay ?? null,
        record.population || null,
        record.sourceTitle || null,
        record.sourceUrl || null,
        record.year || null,
      );
      return `(${Array.from({ length: 14 }, (_, i) => `$${base + i + 1}`).join(", ")})`;
    });
    await client.query(
      `INSERT INTO dose_references
         (substance, normalized_name, aliases, cas_number, e_number, kind, value, unit,
          mg_per_kg_bw_per_day, mg_per_day, population, source_title, source_url, year)
       VALUES ${placeholders.join(", ")}`,
      values,
    );
  }
  await client.query("COMMIT");
  console.log(`Loaded ${records.length} dose reference records into dose_references.`);
  console.log("Attribution: EFSA OpenFoodTox 3.0, CC BY-ND 4.0 — shown in the UI wherever values appear.");
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
