import { describe, expect, it } from "vitest";
import { additiveFromTag, isBarcode, parseProductDetail, parseProductSummary } from "./openfoodfacts";

// Shape trimmed from a real Open Food Facts response (Maggi Noodles, India).
const maggi = {
  code: "8901058022193",
  product_name: "Maggi Noodles",
  brands: "Maggi",
  quantity: "70g",
  nutriscore_grade: "unknown",
  nova_group: 4,
  countries_tags: ["en:india"],
  additives_tags: ["en:e150d", "en:e330", "en:e412", "en:e451", "en:e500", "en:e501", "en:e508", "en:e635"],
  allergens_tags: ["en:gluten", "en:soybeans"],
  ingredients_text: "Refined wheat flour, palm oil, salt, flavour enhancer (635)",
  serving_size: "70 g",
  nutriments: {
    "energy-kcal_100g": 402,
    "fat_100g": 13.5,
    "saturated-fat_100g": 6.6,
    "carbohydrates_100g": 61,
    "sugars_100g": 2.1,
    "fiber_100g": 3.2,
    "proteins_100g": 8.2,
    "salt_100g": 2.9,
    "sodium_100g": 1.16,
  },
};

describe("isBarcode", () => {
  it("accepts EAN/UPC lengths and rejects names", () => {
    expect(isBarcode("8901058022193")).toBe(true);
    expect(isBarcode("3017620422003")).toBe(true);
    expect(isBarcode("maggi")).toBe(false);
    expect(isBarcode("123")).toBe(false);
  });
});

describe("additiveFromTag", () => {
  it("maps tags to E-numbers with common names", () => {
    expect(additiveFromTag("en:e635")).toEqual({ code: "E635", name: "Disodium ribonucleotides" });
    expect(additiveFromTag("en:e322")).toEqual({ code: "E322", name: "Lecithins" });
    expect(additiveFromTag("en:e9999")).toEqual({ code: "E9999", name: undefined });
    expect(additiveFromTag("en:gluten")).toBeNull();
  });
});

describe("parseProductDetail", () => {
  it("parses a real-shaped product with additives and nutrients", () => {
    const product = parseProductDetail(maggi);
    expect(product?.name).toBe("Maggi Noodles");
    expect(product?.novaGroup).toBe(4);
    expect(product?.nutriScore).toBeUndefined(); // "unknown" is not a grade
    expect(product?.additives.map((a) => a.code)).toContain("E635");
    expect(product?.allergens).toEqual(["gluten", "soybeans"]);
    expect(product?.nutrientsPer100g.salt).toBe(2.9);
    expect(product?.url).toBe("https://world.openfoodfacts.org/product/8901058022193");
  });

  it("rejects products without a name or barcode", () => {
    expect(parseProductDetail({ code: "123" })).toBeNull();
    expect(parseProductSummary({ product_name: "Nameless barcode" })).toBeNull();
  });

  it("handles search-hit shapes (brand/country/additive arrays)", () => {
    const summary = parseProductSummary({
      code: "8901058022193",
      product_name: "Maggi Noodles",
      brands: ["xx:maggi"],
      countries: ["en:india"],
      additives: ["en:e635"],
      nutriscore_grade: "d",
    });
    expect(summary?.brands).toBe("maggi");
    expect(summary?.countries).toEqual(["india"]);
    expect(summary?.nutriScore).toBe("D");
    expect(summary?.additives[0].code).toBe("E635");
  });
});
