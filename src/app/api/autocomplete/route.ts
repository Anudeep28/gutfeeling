import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getCompoundSuggestions } from "@/lib/research/autocomplete";

/** GET /api/autocomplete?q=caff -> PubChem compound name suggestions. */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: { code: "unauthorized", message: "Sign in to search." } }, { status: 401 });
  }
  const query = new URL(request.url).searchParams.get("q") || "";
  try {
    return NextResponse.json({ data: { suggestions: await getCompoundSuggestions(query) } });
  } catch {
    // Suggestions are a convenience; never fail the search box over them.
    return NextResponse.json({ data: { suggestions: [] } });
  }
}
