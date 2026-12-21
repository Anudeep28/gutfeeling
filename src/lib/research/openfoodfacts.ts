/**
 * Open Food Facts product lookup and search.
 *
 * Data is crowdsourced and published under the Open Database License (ODbL);
 * attribution and a link back are shown wherever product data appears.
 * The API needs no key but requires an identifying User-Agent and is rate
 * limited (about 15 product reads and 10 searches per minute per IP), so
 * product responses are cached in PostgreSQL (see src/lib/db/products.ts)
 * and search results are kept small.
 */

export type ProductAdditive = {
  /** E-number as used in this app, e.g. "E635". */
  code: string;
  /** Common name when known, e.g. "Disodium ribonucleotides". */
  name?: string;
};

export type ProductNutrients = {
  energyKcal?: number;
  fat?: number;
  saturatedFat?: number;
  carbohydrates?: number;
  sugars?: number;
  fiber?: number;
  proteins?: number;
  salt?: number;
  sodium?: number;
};

export type ProductSummary = {
  barcode: string;
  name: string;
  brands?: string;
  quantity?: string;
  imageUrl?: string;
  nutriScore?: string;
  novaGroup?: number;
  countries: string[];
  additives: ProductAdditive[];
};

export type ProductDetail = ProductSummary & {
  ingredientsText?: string;
  allergens: string[];
  servingSize?: string;
  nutrientsPer100g: ProductNutrients;
  /** Open Food Facts product page, for attribution and corrections. */
  url: string;
};

const USER_AGENT =
  process.env.OPENFOODFACTS_USER_AGENT ||
  "MolecularTable/1.0 (https://github.com/Anudeep28/gutfeeling)";

const PRODUCT_FIELDS = [
  "code",
  "product_name",
  "brands",
  "quantity",
  "image_front_small_url",
  "nutriscore_grade",
  "nova_group",
  "countries_tags",
  "additives_tags",
  "allergens_tags",
  "ingredients_text",
  "serving_size",
  "nutriments",
].join(",");

/** Common additive names so chips read as food chemistry, not just codes. */
export const ADDITIVE_NAMES: Record<string, string> = {
  E100: "Curcumin", E101: "Riboflavin", E102: "Tartrazine", E104: "Quinoline yellow",
  E110: "Sunset yellow", E120: "Carmine", E122: "Azorubine", E124: "Ponceau 4R",
  E129: "Allura red", E131: "Patent blue", E132: "Indigo carmine", E133: "Brilliant blue",
  E140: "Chlorophylls", E150a: "Caramel colour", E150b: "Caramel colour",
  E150c: "Caramel colour", E150d: "Caramel colour", E151: "Brilliant black",
  E155: "Brown HT", E160a: "Carotenes", E160b: "Annatto", E160c: "Paprika extract",
  E162: "Beetroot red", E163: "Anthocyanins", E171: "Titanium dioxide",
  E200: "Sorbic acid", E202: "Potassium sorbate", E210: "Benzoic acid",
  E211: "Sodium benzoate", E212: "Potassium benzoate", E213: "Calcium benzoate",
  E220: "Sulphur dioxide", E221: "Sodium sulphite", E223: "Sodium metabisulphite",
  E224: "Potassium metabisulphite", E249: "Potassium nitrite", E250: "Sodium nitrite",
  E251: "Sodium nitrate", E252: "Potassium nitrate", E260: "Acetic acid",
  E262: "Sodium acetates", E270: "Lactic acid", E280: "Propionic acid",
  E282: "Calcium propionate", E296: "Malic acid", E300: "Ascorbic acid (vitamin C)",
  E301: "Sodium ascorbate", E306: "Tocopherol-rich extract", E307: "Alpha-tocopherol",
  E310: "Propyl gallate", E319: "TBHQ", E320: "BHA", E321: "BHT",
  E322: "Lecithins", E325: "Sodium lactate", E330: "Citric acid",
  E331: "Sodium citrates", E332: "Potassium citrates", E334: "Tartaric acid",
  E338: "Phosphoric acid", E339: "Sodium phosphates", E340: "Potassium phosphates",
  E341: "Calcium phosphates", E385: "Calcium disodium EDTA", E392: "Rosemary extract",
  E400: "Alginic acid", E401: "Sodium alginate", E406: "Agar", E407: "Carrageenan",
  E410: "Locust bean gum", E412: "Guar gum", E414: "Acacia gum", E415: "Xanthan gum",
  E418: "Gellan gum", E420: "Sorbitol", E421: "Mannitol", E422: "Glycerol",
  E440: "Pectins", E450: "Diphosphates", E451: "Triphosphates", E452: "Polyphosphates",
  E460: "Cellulose", E466: "Carboxymethyl cellulose", E471: "Mono- and diglycerides",
  E472e: "DATEM", E475: "Polyglycerol esters", E476: "Polyglycerol polyricinoleate",
  E481: "Sodium stearoyl lactylate", E491: "Sorbitan monostearate",
  E500: "Sodium carbonates", E501: "Potassium carbonates", E503: "Ammonium carbonates",
  E504: "Magnesium carbonates", E508: "Potassium chloride", E509: "Calcium chloride",
  E511: "Magnesium chloride", E516: "Calcium sulphate", E524: "Sodium hydroxide",
  E551: "Silicon dioxide", E552: "Calcium silicate", E553b: "Talc",
  E621: "Monosodium glutamate (MSG)", E627: "Disodium guanylate",
  E631: "Disodium inosinate", E635: "Disodium ribonucleotides",
  E640: "Glycine", E903: "Carnauba wax", E950: "Acesulfame K",
  E951: "Aspartame", E952: "Cyclamates", E954: "Saccharin", E955: "Sucralose",
  E957: "Thaumatin", E960: "Steviol glycosides", E961: "Neotame",
  E968: "Erythritol", E1101: "Proteases", E1200: "Polydextrose",
  E1400: "Dextrins", E1404: "Oxidised starch", E1412: "Distarch phosphate",
  E1414: "Acetylated distarch phosphate", E1422: "Acetylated distarch adipate",
  E1442: "Hydroxypropyl distarch phosphate", E1450: "Starch sodium octenyl succinate",
  E1505: "Triethyl citrate", E1520: "Propylene glycol",
};

export function additiveFromTag(tag: string): ProductAdditive | null {
  const match = String(tag).toLowerCase().match(/e(\d{3,4}[a-z]?)$/);
  if (!match) return null;
  const code = `E${match[1]}`;
  return { code, name: ADDITIVE_NAMES[code] };
}

export function isBarcode(value: string): boolean {
  return /^\d{8,14}$/.test(value.trim());
}

function cleanGrade(value: unknown): string | undefined {
  const grade = String(value || "").toLowerCase();
  return ["a", "b", "c", "d", "e"].includes(grade) ? grade.toUpperCase() : undefined;
}

function numberOrUndefined(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function tagNames(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return tags
    .map((tag) => String(tag).replace(/^[a-z]{2}:/, "").replace(/-/g, " "))
    .filter(Boolean);
}

type RawProduct = Record<string, unknown>;

function additivesOf(raw: RawProduct): ProductAdditive[] {
  const tags = (raw.additives_tags as string[]) || (raw.additives as string[]) || [];
  const seen = new Set<string>();
  const additives: ProductAdditive[] = [];
  for (const tag of tags) {
    const additive = additiveFromTag(tag);
    if (additive && !seen.has(additive.code)) {
      seen.add(additive.code);
      additives.push(additive);
    }
  }
  return additives;
}

export function parseProductSummary(raw: RawProduct): ProductSummary | null {
  const barcode = String(raw.code || "").trim();
  const name = String(raw.product_name || "").trim();
  if (!barcode || !name) return null;
  const brands = Array.isArray(raw.brands)
    ? raw.brands.map((brand) => String(brand).replace(/^[a-z]{2}:/, "").replace(/-/g, " ")).join(", ")
    : raw.brands
      ? String(raw.brands)
      : undefined;
  return {
    barcode,
    name,
    brands: brands || undefined,
    quantity: raw.quantity ? String(raw.quantity) : undefined,
    imageUrl: raw.image_front_small_url ? String(raw.image_front_small_url) : undefined,
    nutriScore: cleanGrade(raw.nutriscore_grade),
    novaGroup: numberOrUndefined(raw.nova_group),
    countries: tagNames(raw.countries_tags || raw.countries),
    additives: additivesOf(raw),
  };
}

export function parseProductDetail(raw: RawProduct): ProductDetail | null {
  const summary = parseProductSummary(raw);
  if (!summary) return null;
  const nutriments = (raw.nutriments || {}) as Record<string, unknown>;
  return {
    ...summary,
    ingredientsText: raw.ingredients_text ? String(raw.ingredients_text) : undefined,
    allergens: tagNames(raw.allergens_tags || raw.allergens),
    servingSize: raw.serving_size ? String(raw.serving_size) : undefined,
    nutrientsPer100g: {
      energyKcal: numberOrUndefined(nutriments["energy-kcal_100g"]),
      fat: numberOrUndefined(nutriments["fat_100g"]),
      saturatedFat: numberOrUndefined(nutriments["saturated-fat_100g"]),
      carbohydrates: numberOrUndefined(nutriments["carbohydrates_100g"]),
      sugars: numberOrUndefined(nutriments["sugars_100g"]),
      fiber: numberOrUndefined(nutriments["fiber_100g"]),
      proteins: numberOrUndefined(nutriments["proteins_100g"]),
      salt: numberOrUndefined(nutriments["salt_100g"]),
      sodium: numberOrUndefined(nutriments["sodium_100g"]),
    },
    url: `https://world.openfoodfacts.org/product/${summary.barcode}`,
  };
}

export class OpenFoodFactsError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (response.status === 429) {
    throw new OpenFoodFactsError(
      "Open Food Facts is rate limiting product lookups right now. Try again in a minute.",
      429,
    );
  }
  if (!response.ok) {
    throw new OpenFoodFactsError(`Open Food Facts request failed (${response.status}).`, response.status);
  }
  return response.json();
}

/** Fetch one product by barcode. Returns null when OFF has no such product. */
export async function fetchProductByBarcode(barcode: string): Promise<ProductDetail | null> {
  let payload: { status?: number; product?: RawProduct };
  try {
    payload = (await fetchJson(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}?fields=${PRODUCT_FIELDS}`,
    )) as { status?: number; product?: RawProduct };
  } catch (error) {
    // The API answers 404 (older versions: status 0) for unknown barcodes.
    if (error instanceof OpenFoodFactsError && error.status === 404) return null;
    throw error;
  }
  if (!payload.product || payload.status === 0) return null;
  return parseProductDetail(payload.product);
}

/**
 * Search products by name via Search-a-licious. Products sold in India are
 * listed first, since that is where most readers shop; nothing is hidden.
 */
export async function searchProducts(query: string, pageSize = 12): Promise<ProductSummary[]> {
  const payload = (await fetchJson(
    `https://search.openfoodfacts.org/search?q=${encodeURIComponent(query)}&page_size=${pageSize}`,
  )) as { hits?: RawProduct[] };
  const products = (payload.hits || [])
    .map(parseProductSummary)
    .filter((product): product is ProductSummary => product !== null);
  return products.sort((a, b) => {
    const aIndia = a.countries.includes("india") ? 0 : 1;
    const bIndia = b.countries.includes("india") ? 0 : 1;
    return aIndia - bIndia;
  });
}
