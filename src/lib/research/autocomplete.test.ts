import { describe, expect, it } from "vitest";
import { parseAutocomplete } from "./autocomplete";
import { reportCacheKey } from "./cache-key";

describe("parseAutocomplete", () => {
  it("returns deduped compound suggestions", () => {
    expect(parseAutocomplete({ dictionary_terms: { compound: ["Caffeine", "caffeine", "Caffeic acid", ""] } }))
      .toEqual(["Caffeine", "Caffeic acid"]);
  });

  it("returns an empty list for malformed payloads", () => {
    expect(parseAutocomplete(null)).toEqual([]);
    expect(parseAutocomplete({})).toEqual([]);
    expect(parseAutocomplete({ dictionary_terms: { compound: "caffeine" } })).toEqual([]);
  });
});

describe("reportCacheKey", () => {
  it("normalises case and whitespace so repeats hit the cache", () => {
    expect(reportCacheKey({ chemical: "  Sodium   Benzoate " }))
      .toBe(reportCacheKey({ chemical: "sodium benzoate" }));
  });

  it("keeps plain, direct and nutrient reports apart", () => {
    const plain = reportCacheKey({ chemical: "orange fruit" });
    const direct = reportCacheKey({ chemical: "orange fruit", direct: true });
    const nutrient = reportCacheKey({ chemical: "orange fruit", nutrient: "Vitamin C" });
    expect(new Set([plain, direct, nutrient]).size).toBe(3);
  });
});
