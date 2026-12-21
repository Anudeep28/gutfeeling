import { query } from "./client";
import type { ChemicalReport, EvidenceBundle, HistoryEntry } from "@/lib/research/types";

export interface CachedReport {
  cacheKey: string;
  evidence: EvidenceBundle;
  report: ChemicalReport;
  sourceCount: number;
  updatedAt: Date;
}

interface DbCachedReport {
  cache_key: string;
  evidence: EvidenceBundle;
  report: ChemicalReport;
  source_count: number;
  updated_at: Date;
}

function toCachedReport(row: DbCachedReport): CachedReport {
  return {
    cacheKey: row.cache_key,
    evidence: row.evidence,
    report: row.report,
    sourceCount: row.source_count,
    updatedAt: new Date(row.updated_at),
  };
}

export async function getCachedReport(cacheKey: string): Promise<CachedReport | null> {
  const result = await query<DbCachedReport>(
    "SELECT cache_key, evidence, report, source_count, updated_at FROM report_cache WHERE cache_key = $1",
    [cacheKey],
  );
  const row = result.rows[0];
  return row ? toCachedReport(row) : null;
}

/** Newest compound-mode report for an E-number (PubChem name lookup does not resolve E-numbers). */
export async function getCachedReportByENumber(eNumber: string): Promise<CachedReport | null> {
  const result = await query<DbCachedReport>(
    `SELECT cache_key, evidence, report, source_count, updated_at
     FROM report_cache WHERE e_number = $1 AND mode = 'compound'
     ORDER BY updated_at DESC LIMIT 1`,
    [eNumber.toUpperCase()],
  );
  const row = result.rows[0];
  return row ? toCachedReport(row) : null;
}

/** Newest compound-mode report for a PubChem CID, however it was originally keyed. */
export async function getCachedReportByCid(cid: number): Promise<CachedReport | null> {
  const result = await query<DbCachedReport>(
    `SELECT cache_key, evidence, report, source_count, updated_at
     FROM report_cache WHERE cid = $1 AND mode = 'compound'
     ORDER BY updated_at DESC LIMIT 1`,
    [cid],
  );
  const row = result.rows[0];
  return row ? toCachedReport(row) : null;
}

export async function saveCachedReport(params: {
  cacheKey: string;
  query: string;
  nutrient?: string;
  mode?: "compound" | "nutrient";
  evidence: EvidenceBundle;
  report: ChemicalReport;
}): Promise<void> {
  await query(
    `INSERT INTO report_cache (cache_key, cid, query, nutrient, title, evidence, report, source_count, mode, e_number)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10)
     ON CONFLICT (cache_key) DO UPDATE SET
       cid = EXCLUDED.cid,
       title = EXCLUDED.title,
       evidence = EXCLUDED.evidence,
       report = EXCLUDED.report,
       source_count = EXCLUDED.source_count,
       mode = EXCLUDED.mode,
       e_number = EXCLUDED.e_number,
       updated_at = NOW()`,
    [
      params.cacheKey,
      params.evidence.identity.cid,
      params.query,
      params.nutrient || null,
      params.evidence.identity.title,
      JSON.stringify(params.evidence),
      JSON.stringify(params.report),
      params.evidence.sources.length,
      params.mode || (params.nutrient ? "nutrient" : "compound"),
      params.evidence.identity.eNumber || null,
    ],
  );
}

interface DbHistoryEntry {
  cache_key: string;
  query: string;
  nutrient: string | null;
  title: string;
  source_count: number;
  bookmarked: boolean;
  created_at: Date;
}

/** Latest successful search per cached report, bookmarked entries first. */
export async function getUserHistory(userId: number, limit = 30): Promise<HistoryEntry[]> {
  const result = await query<DbHistoryEntry>(
    `SELECT
       s.cache_key,
       (ARRAY_AGG(s.query ORDER BY s.created_at DESC))[1] AS query,
       (ARRAY_AGG(s.nutrient ORDER BY s.created_at DESC))[1] AS nutrient,
       c.title,
       c.source_count,
       BOOL_OR(s.bookmarked) AS bookmarked,
       MAX(s.created_at) AS created_at
     FROM searches s
     JOIN report_cache c ON c.cache_key = s.cache_key
     WHERE s.user_id = $1 AND s.status = 'success' AND s.cache_key IS NOT NULL
     GROUP BY s.cache_key, c.title, c.source_count
     ORDER BY BOOL_OR(s.bookmarked) DESC, MAX(s.created_at) DESC
     LIMIT $2`,
    [userId, limit],
  );
  return result.rows
    .map((row) => ({
      cacheKey: row.cache_key,
      query: row.query,
      nutrient: row.nutrient,
      title: row.title,
      sourceCount: row.source_count,
      bookmarked: row.bookmarked,
      createdAt: new Date(row.created_at).toISOString(),
    }))
    .sort((a, b) => Number(b.bookmarked) - Number(a.bookmarked) || b.createdAt.localeCompare(a.createdAt));
}

export async function setBookmark(userId: number, cacheKey: string, bookmarked: boolean): Promise<boolean> {
  const result = await query(
    "UPDATE searches SET bookmarked = $3 WHERE user_id = $1 AND cache_key = $2 AND status = 'success'",
    [userId, cacheKey, bookmarked],
  );
  return (result.rowCount || 0) > 0;
}
