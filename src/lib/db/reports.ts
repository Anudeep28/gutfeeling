import { query } from "./client";
import type { ChemicalReport, EvidenceBundle, HistoryEntry } from "@/lib/research/types";

export interface CachedReport {
  cacheKey: string;
  evidence: EvidenceBundle;
  report: ChemicalReport;
  sourceCount: number;
}

interface DbCachedReport {
  cache_key: string;
  evidence: EvidenceBundle;
  report: ChemicalReport;
  source_count: number;
}

export async function getCachedReport(cacheKey: string): Promise<CachedReport | null> {
  const result = await query<DbCachedReport>(
    "SELECT cache_key, evidence, report, source_count FROM report_cache WHERE cache_key = $1",
    [cacheKey],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { cacheKey: row.cache_key, evidence: row.evidence, report: row.report, sourceCount: row.source_count };
}

export async function saveCachedReport(params: {
  cacheKey: string;
  query: string;
  nutrient?: string;
  evidence: EvidenceBundle;
  report: ChemicalReport;
}): Promise<void> {
  await query(
    `INSERT INTO report_cache (cache_key, cid, query, nutrient, title, evidence, report, source_count)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
     ON CONFLICT (cache_key) DO UPDATE SET
       cid = EXCLUDED.cid,
       title = EXCLUDED.title,
       evidence = EXCLUDED.evidence,
       report = EXCLUDED.report,
       source_count = EXCLUDED.source_count,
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
