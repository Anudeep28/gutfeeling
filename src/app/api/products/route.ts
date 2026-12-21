import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getCachedProduct, saveCachedProduct } from "@/lib/db/products";
import {
  fetchProductByBarcode,
  isBarcode,
  OpenFoodFactsError,
  searchProducts,
} from "@/lib/research/openfoodfacts";

/**
 * GET /api/products?barcode=8901058022193  -> one product (cached 30 days)
 * GET /api/products?q=maggi+noodles        -> product search, India first
 *
 * Product lookups do not count against the daily report limit: no report is
 * generated until the reader taps an additive.
 */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in to look up products." } },
      { status: 401 },
    );
  }
  const params = new URL(request.url).searchParams;
  const barcode = (params.get("barcode") || "").trim();
  const queryText = (params.get("q") || "").trim();

  try {
    if (barcode) {
      if (!isBarcode(barcode)) {
        return NextResponse.json(
          { error: { code: "invalid_barcode", message: "A barcode is 8 to 14 digits." } },
          { status: 400 },
        );
      }
      const cached = await getCachedProduct(barcode).catch(() => null);
      if (cached) return NextResponse.json({ data: { product: cached, cached: true } });
      const product = await fetchProductByBarcode(barcode);
      if (!product) {
        return NextResponse.json(
          {
            error: {
              code: "not_found",
              message:
                "Open Food Facts has no product with that barcode yet. It is crowdsourced — you can add it there, or search by product name.",
            },
          },
          { status: 404 },
        );
      }
      await saveCachedProduct(product).catch(() => undefined);
      return NextResponse.json({ data: { product, cached: false } });
    }

    if (queryText.length >= 2) {
      const products = await searchProducts(queryText.slice(0, 80));
      return NextResponse.json({ data: { products } });
    }

    return NextResponse.json(
      { error: { code: "missing_query", message: "Give a barcode or a product name." } },
      { status: 400 },
    );
  } catch (error) {
    if (error instanceof OpenFoodFactsError) {
      return NextResponse.json(
        { error: { code: "open_food_facts", message: error.message } },
        { status: error.status === 429 ? 429 : 502 },
      );
    }
    return NextResponse.json(
      { error: { code: "product_lookup_failed", message: "Product lookup failed. Try again." } },
      { status: 502 },
    );
  }
}
