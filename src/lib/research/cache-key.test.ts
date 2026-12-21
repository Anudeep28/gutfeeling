import { describe, expect, it } from "vitest";
import { cacheMode, cidCacheKey, isCacheFresh, reportCacheKey, REPORT_CACHE_TTL_DAYS } from "./cache-key";

describe("report cache keys", () => {
  it("keeps modes apart for the same typed text", () => {
    expect(reportCacheKey({ chemical: "Turmeric" })).toBe("turmeric|plain");
    expect(reportCacheKey({ chemical: "Turmeric", direct: true })).toBe("turmeric|direct");
    expect(reportCacheKey({ chemical: "Turmeric", nutrient: "Curcumin" })).toBe("turmeric|nutrient:curcumin");
  });

  it("canonicalises compound reports by CID", () => {
    expect(cidCacheKey(2519)).toBe("cid:2519|compound");
    expect(cacheMode({})).toBe("compound");
    expect(cacheMode({ nutrient: "Curcumin" })).toBe("nutrient");
  });

  it("treats reports as fresh only within the TTL", () => {
    const now = new Date("2026-12-21T00:00:00Z");
    const day = 24 * 60 * 60 * 1000;
    expect(isCacheFresh(new Date(now.getTime() - (REPORT_CACHE_TTL_DAYS - 1) * day), now)).toBe(true);
    expect(isCacheFresh(new Date(now.getTime() - (REPORT_CACHE_TTL_DAYS + 1) * day), now)).toBe(false);
  });
});
