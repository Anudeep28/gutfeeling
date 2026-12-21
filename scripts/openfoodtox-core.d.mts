export type OpenFoodToxRecord = {
  substance: string;
  normalizedName: string;
  aliases: string[];
  casNumber?: string;
  eNumber?: string;
  kind: string;
  value: number;
  unit: string;
  mgPerKgBwPerDay?: number;
  mgPerDay?: number;
  population?: string;
  sourceTitle?: string;
  sourceUrl?: string;
  year?: number;
};

export function normalizeName(value: unknown): string;
export function extractENumber(value: unknown): string | undefined;
export function normalizeUnit(
  value: number,
  unit: unknown,
): { mgPerKgBwPerDay?: number; mgPerDay?: number };
export function transformOpenFoodTox(sheets: Record<string, unknown[][]>): OpenFoodToxRecord[];
export const KIND_PREFERENCE: Record<string, number>;
