import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { generateReport } from "@/lib/research/deepseek";
import { parseChemicalQuery } from "@/lib/research/schema";
import { gatherEvidence, resolveCid } from "@/lib/research/sources";
import { cacheMode, cidCacheKey, isCacheFresh, reportCacheKey } from "@/lib/research/cache-key";
import { discoverUsdaFood, getUsdaDiscoverySource } from "@/lib/research/usda";
import { ensureInitialized } from "@/lib/db/init";
import { getSession } from "@/lib/auth/session";
import { countSuccessfulSearchesToday, recordSearch } from "@/lib/db/searches";
import { getCachedReport, getCachedReportByCid, getCachedReportByENumber, saveCachedReport, type CachedReport } from "@/lib/db/reports";
import { attachDoseAssessment } from "@/lib/db/dose";

const DAILY_SEARCH_LIMIT = 15;

export async function POST(request: Request) {
  let userId: number | null = null;
  let query: string | null = null;
  let nutrient: string | undefined;

  try {
    await ensureInitialized();
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: { code: "unauthorized", message: "Sign in to run a search." } }, { status: 401 });
    }
    userId = session.id;

    const body = await request.json();
    const parsed = parseChemicalQuery(body);
    query = parsed.chemical;
    nutrient = parsed.nutrient;
    const typedCacheKey = reportCacheKey(parsed);
    const mode = cacheMode(parsed);

    async function serveCached(cached: CachedReport, stale: boolean) {
      const evidence = await attachDoseAssessment(cached.evidence);
      if (evidence !== cached.evidence && !stale) {
        await saveCachedReport({
          cacheKey: cached.cacheKey,
          query: parsed.chemical,
          nutrient,
          mode,
          evidence,
          report: cached.report,
        }).catch(() => undefined);
      }
      await recordSearch({
        userId: userId!,
        query: parsed.chemical,
        nutrient,
        status: "success",
        sourceCount: cached.sourceCount,
        cacheKey: cached.cacheKey,
        cached: true,
      });
      const used = await countSuccessfulSearchesToday(userId!);
      return NextResponse.json({
        data: {
          evidence,
          report: cached.report,
          cached: true,
          stale,
          cacheKey: cached.cacheKey,
          remaining: Math.max(0, DAILY_SEARCH_LIMIT - used),
        },
      });
    }

    // Repeat searches are served from the report cache: no evidence APIs, no
    // DeepSeek call, and no charge against the daily limit. Reports older
    // than the TTL are regenerated below when the limit allows.
    let staleCached: CachedReport | null = null;
    const typedCached = await getCachedReport(typedCacheKey);
    if (typedCached && isCacheFresh(typedCached.updatedAt)) return serveCached(typedCached, false);
    if (typedCached) staleCached = typedCached;

    const food = await discoverUsdaFood(parsed.chemical);
    if (food && !nutrient && !parsed.direct) {
      return NextResponse.json({ data: { selection: food } });
    }

    // Synonyms, CAS numbers and E-numbers for the same compound share one
    // cached report via its PubChem CID (compound mode only; nutrient
    // reports keep their food context).
    let cacheKey = typedCacheKey;
    if (mode === "compound") {
      const cid = await resolveCid(parsed.chemical);
      if (cid) {
        cacheKey = cidCacheKey(cid);
        const cidCached = await getCachedReportByCid(cid);
        if (cidCached && isCacheFresh(cidCached.updatedAt)) return serveCached(cidCached, false);
        if (cidCached && !staleCached) staleCached = cidCached;
      } else if (/^e\d{3,4}[a-z]?$/i.test(parsed.chemical.trim())) {
        const eCached = await getCachedReportByENumber(parsed.chemical.trim());
        if (eCached && isCacheFresh(eCached.updatedAt)) return serveCached(eCached, false);
        if (eCached && !staleCached) staleCached = eCached;
      }
    }

    const todayCount = await countSuccessfulSearchesToday(userId);
    if (todayCount >= DAILY_SEARCH_LIMIT) {
      // A stale report beats an error: serve it and let the next search refresh it.
      if (staleCached) return serveCached(staleCached, true);
      return NextResponse.json(
        {
          error: {
            code: "daily_limit_exceeded",
            message: `You have reached your limit of ${DAILY_SEARCH_LIMIT} new searches today. Reports in your history are still free to reopen.`,
          },
        },
        { status: 429 },
      );
    }

    let evidence;
    if (food && nutrient) {
      const selected = food.nutrients.find((item) => item.name.toLowerCase() === nutrient!.toLowerCase());
      if (!selected) {
        return NextResponse.json(
          { error: { code: "validation_error", message: "Select a nutrient returned by USDA." } },
          { status: 422 },
        );
      }
      evidence = await gatherEvidence(selected.name.split(",")[0], getUsdaDiscoverySource(food), parsed.chemical);
    } else {
      evidence = await gatherEvidence(parsed.chemical);
    }

    evidence = await attachDoseAssessment(evidence);
    const report = await generateReport(evidence);
    await saveCachedReport({ cacheKey, query: parsed.chemical, nutrient, mode, evidence, report });
    await recordSearch({
      userId,
      query: query || parsed.chemical,
      nutrient,
      status: "success",
      sourceCount: evidence.sources.length,
      cacheKey,
      cached: false,
    });

    return NextResponse.json({
      data: {
        evidence,
        report,
        cached: false,
        cacheKey,
        remaining: Math.max(0, DAILY_SEARCH_LIMIT - todayCount - 1),
      },
    });
  } catch (error) {
    if (userId && query) {
      const message = error instanceof Error ? error.message : "Report generation failed.";
      await recordSearch({
        userId,
        query,
        nutrient,
        status: "failed",
        sourceCount: 0,
        errorMessage: message,
      }).catch(() => undefined);
    }

    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: { code: "validation_error", message: error.issues[0]?.message || "Invalid request." } },
        { status: 422 },
      );
    }
    const message = error instanceof Error ? error.message : "Report generation failed.";
    const status = message.includes("not found") ? 404 : message.includes("not configured") ? 503 : 502;
    return NextResponse.json({ error: { code: "research_failed", message } }, { status });
  }
}
