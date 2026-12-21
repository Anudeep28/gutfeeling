import { query } from "./client";
import type { ProductDetail } from "@/lib/research/openfoodfacts";

/** Products change slowly; a month-old label is still useful and polite. */
export const PRODUCT_CACHE_TTL_DAYS = 30;

export async function getCachedProduct(barcode: string): Promise<ProductDetail | null> {
  const result = await query<{ data: ProductDetail }>(
    `SELECT data FROM product_cache
     WHERE barcode = $1 AND fetched_at > NOW() - ($2 || ' days')::interval`,
    [barcode, String(PRODUCT_CACHE_TTL_DAYS)],
  );
  return result.rows[0]?.data || null;
}

export async function saveCachedProduct(product: ProductDetail): Promise<void> {
  await query(
    `INSERT INTO product_cache (barcode, data, fetched_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (barcode) DO UPDATE SET data = EXCLUDED.data, fetched_at = NOW()`,
    [product.barcode, JSON.stringify(product)],
  );
}
