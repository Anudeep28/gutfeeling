import { NextResponse } from "next/server";
import { ensureInitialized } from "@/lib/db/init";
import { getSession } from "@/lib/auth/session";
import { getCachedReport, getUserHistory, setBookmark } from "@/lib/db/reports";
import { recordSearch } from "@/lib/db/searches";
import { attachDoseAssessment } from "@/lib/db/dose";

/**
 * GET /api/reports/history            -> the signed-in user's report history
 * GET /api/reports/history?cacheKey=… -> reopen one cached report (free)
 */
export async function GET(request: Request) {
  try {
    await ensureInitialized();
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: { code: "unauthorized", message: "Sign in to view your history." } }, { status: 401 });
    }

    const cacheKey = new URL(request.url).searchParams.get("cacheKey");
    if (!cacheKey) {
      return NextResponse.json({ data: { history: await getUserHistory(session.id) } });
    }

    const cached = await getCachedReport(cacheKey);
    if (!cached) {
      return NextResponse.json({ error: { code: "not_found", message: "That report is no longer available." } }, { status: 404 });
    }
    await recordSearch({
      userId: session.id,
      query: cached.evidence.chemical,
      status: "success",
      sourceCount: cached.sourceCount,
      cacheKey,
      cached: true,
    });
    return NextResponse.json({
      data: { evidence: await attachDoseAssessment(cached.evidence), report: cached.report, cached: true, cacheKey },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load history.";
    return NextResponse.json({ error: { code: "history_error", message } }, { status: 500 });
  }
}

/** PATCH /api/reports/history  { cacheKey, bookmarked } */
export async function PATCH(request: Request) {
  try {
    await ensureInitialized();
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: { code: "unauthorized", message: "Sign in to bookmark reports." } }, { status: 401 });
    }
    const body = (await request.json()) as { cacheKey?: unknown; bookmarked?: unknown };
    if (typeof body.cacheKey !== "string" || typeof body.bookmarked !== "boolean") {
      return NextResponse.json(
        { error: { code: "validation_error", message: "Provide cacheKey and bookmarked." } },
        { status: 422 },
      );
    }
    const updated = await setBookmark(session.id, body.cacheKey, body.bookmarked);
    if (!updated) {
      return NextResponse.json({ error: { code: "not_found", message: "Report not in your history." } }, { status: 404 });
    }
    return NextResponse.json({ data: { cacheKey: body.cacheKey, bookmarked: body.bookmarked } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update bookmark.";
    return NextResponse.json({ error: { code: "history_error", message } }, { status: 500 });
  }
}
