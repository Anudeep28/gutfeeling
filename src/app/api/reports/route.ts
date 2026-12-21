import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { generateReport } from "@/lib/research/deepseek";
import { parseChemicalQuery } from "@/lib/research/schema";
import { gatherEvidence } from "@/lib/research/sources";
import { reportCacheKey } from "@/lib/research/cache-key";
import { discoverUsdaFood, getUsdaDiscoverySource } from "@/lib/research/usda";
import { ensureInitialized } from "@/lib/db/init";
import { getSession } from "@/lib/auth/session";
import { countSuccessfulSearchesToday, recordSearch } from "@/lib/db/searches";
import { getCachedReport, saveCachedReport } from "@/lib/db/reports";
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
    const cacheKey = reportCacheKey(parsed);

    // Repeat searches are served from the report cache: no evidence APIs, no
    // DeepSeek call, and no charge against the daily limit.
    const cached = await getCachedReport(cacheKey);
    if (cached) {
      const evidence = await attachDoseAssessment(cached.evidence);
      if (evidence !== cached.evidence) {
        await saveCachedReport({ cacheKey, query: parsed.chemical, nutrient, evidence, report: cached.report }).catch(
          () => undefined,
        );
      }
      await recordSearch({
        userId,
        query: parsed.chemical,
        nutrient,
        status: "success",
        sourceCount: cached.sourceCount,
        cacheKey,
        cached: true,
      });
      const used = await countSuccessfulSearchesToday(userId);
      return NextResponse.json({
        data: {
          evidence,
          report: cached.report,
          cached: true,
          cacheKey,
          remaining: Math.max(0, DAILY_SEARCH_LIMIT - used),
        },
      });
    }

    const food = await discoverUsdaFood(parsed.chemical);
    if (food && !nutrient && !parsed.direct) {
      return NextResponse.json({ data: { selection: food } });
    }

    const todayCount = await countSuccessfulSearchesToday(userId);
    if (todayCount >= DAILY_SEARCH_LIMIT) {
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
    await saveCachedReport({ cacheKey, query: parsed.chemical, nutrient, evidence, report });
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
