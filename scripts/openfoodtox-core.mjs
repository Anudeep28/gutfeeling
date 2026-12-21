/**
 * Transform EFSA OpenFoodTox 3.0 (IUCLID export) sheets into dose reference
 * records for the dose calculator.
 *
 * OpenFoodTox is published by EFSA under CC BY-ND 4.0. Because derivatives
 * must not be redistributed, the transformed records are loaded into the
 * app's own database by scripts/ingest-openfoodtox.mjs at deploy time and are
 * never committed to this repository. Attribution is shown wherever a value
 * is displayed.
 *
 * Only human health-based guidance values that a lay reader can act on are
 * kept: ADI, ARfD, UL, TDI, TWI/PTWI, MTDI and RfD for human populations.
 * TTC thresholds, margins of exposure, PNECs, operator exposure levels and
 * animal/ecotox values are deliberately excluded.
 */

const HUMAN_POPULATIONS = new Set([
  "consumers",
  "adults",
  "children",
  "infants",
  "toddlers",
  "adolescents",
  "pregnant women",
  "lactating women",
  "elderly",
]);

export function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[()]/g, "")
    .trim();
}

/** "Acesulfame K (E 950)" -> "E950"; also matches a bare "E322". */
export function extractENumber(value) {
  const match = String(value || "").match(/\bE\s?(\d{3,4}[a-z]?)\b/i);
  return match ? `E${match[1].toLowerCase()}` : undefined;
}

/**
 * Normalise a published value+unit to mg/kg bw/day or mg/day.
 * Returns {} for units that are not a daily human intake (mg/kg food, %, ...).
 */
export function normalizeUnit(value, unit) {
  if (!Number.isFinite(value) || !unit) return {};
  const u = String(unit).replace(/Â/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const perKg = {
    "mg/kg bw/day": 1,
    "mg/kg bw": 1, // ARfD is a single-day value expressed per kg bw
    "µg/kg bw/day": 0.001,
    "μg/kg bw/day": 0.001,
    "ug/kg bw/day": 0.001,
    "µg/kg bw": 0.001,
    "μg/kg bw": 0.001,
    "ng/kg bw/day": 0.000001,
    "mg/kg bw/week": 1 / 7,
    "µg/kg bw/week": 0.001 / 7,
    "μg/kg bw/week": 0.001 / 7,
    "ng/kg bw/week": 0.000001 / 7,
  };
  if (u in perKg) return { mgPerKgBwPerDay: value * perKg[u] };
  const perDay = {
    "mg/day": 1,
    "mg/person/day": 1,
    "µg/day": 0.001,
    "μg/day": 0.001,
    "ug/day": 0.001,
    "g/day": 1000,
    "g/person/day": 1000,
  };
  if (u in perDay) return { mgPerDay: value * perDay[u] };
  return {};
}

function rowsToObjects(rows) {
  if (!rows || rows.length === 0) return [];
  const header = rows[0].map((cell) => (cell == null ? "" : String(cell)));
  return rows.slice(1).map((row) => {
    const obj = {};
    header.forEach((name, index) => {
      if (name) obj[name] = row[index] ?? null;
    });
    return obj;
  });
}

function pickValue(row, lowerKey, upperKey) {
  const lower = row[lowerKey];
  const upper = row[upperKey];
  if (Number.isFinite(upper)) return upper;
  if (Number.isFinite(lower)) return lower;
  return null;
}

function yearFromDossier(dossier) {
  if (!dossier) return undefined;
  const doi = String(dossier["LiteratureReference.LinkToPersistentIdentifier"] || "");
  const doiYear = doi.match(/j\.efsa\.(\d{4})\./);
  if (doiYear) return Number(doiYear[1]);
  const date = String(dossier["LiteratureReference.DateOfEvaluation"] || "");
  const dateYear = date.match(/(\d{4})/);
  return dateYear ? Number(dateYear[1]) : undefined;
}

function doiUrl(dossier) {
  const raw = String(dossier?.["LiteratureReference.LinkToPersistentIdentifier"] || "").trim();
  const match = raw.match(/10\.\d{4,9}\/[^\s]+/);
  return match ? `https://doi.org/${match[0]}` : undefined;
}

const OTHER_KIND_PATTERN = /^(UL|TDI|TWI|PTWI|MTDI|RfD)\b/;

function otherKind(row) {
  const descriptor = row["HumanHealthHazardCharacteristics.OtherReferenceValues.ReferenceValueDescriptor"];
  const other = row["HumanHealthHazardCharacteristics.OtherReferenceValues.ReferenceValueDescriptor.Other"];
  const label = descriptor && descriptor !== "other:" ? descriptor : other;
  const match = String(label || "").match(OTHER_KIND_PATTERN);
  if (!match) return null;
  return match[1] === "MTDI" ? "TDI" : match[1] === "RfD" ? "ADI" : match[1];
}

/**
 * @param {Record<string, unknown[][]>} sheets raw sheet rows keyed by sheet name
 * @returns {Array<object>} dose reference records, deduplicated
 */
export function transformOpenFoodTox(sheets) {
  const refSubs = rowsToObjects(sheets["REF_SUB"]);
  const substances = rowsToObjects(sheets["SUB"]);
  const toxRows = rowsToObjects(sheets["FLEX_SUM.ToxRefValues"]);
  const dossiers = rowsToObjects(sheets["DOSSIER"]);
  const dossierDocs = rowsToObjects(sheets["DOSSIER_DOCS"]);

  const refByUuid = new Map(refSubs.map((row) => [row["Document UUID"], row]));
  const substanceByUuid = new Map(substances.map((row) => [row["Document UUID"], row]));
  const dossierByUuid = new Map(dossiers.map((row) => [row["Document UUID"], row]));
  const dossierUuidByDocument = new Map(
    dossierDocs.map((row) => [row["DOCUMENT UUID"], row["DOSSIER UUID"]]),
  );

  // The same guidance value is repeated across every EFSA output that cites
  // it. Keep one record per substance/kind/value/population, from the most
  // recent output, so the calculator does not list duplicates. Genuinely
  // different values (e.g. an ADI revised in a later opinion) are all kept
  // and ordered newest-first at lookup time.
  const byKey = new Map();

  function push(record) {
    const key = [
      record.casNumber || record.normalizedName,
      record.kind,
      record.value,
      record.unit,
      record.population || "",
    ].join("|");
    const existing = byKey.get(key);
    if (!existing || (record.year || 0) > (existing.year || 0)) byKey.set(key, record);
  }

  for (const row of toxRows) {
    const substance = substanceByUuid.get(row["Parent UUID"]);
    if (!substance) continue;
    const ref = refByUuid.get(substance["ReferenceSubstance.ReferenceSubstance"]);
    const name =
      substance["ChemicalName"] ||
      ref?.["ReferenceSubstanceName"] ||
      ref?.["PARAM NAME"] ||
      ref?.["COM NAME [EFSA OFT2.0]"];
    if (!name) continue;

    const casNumber = ref?.["Inventory.CASNumber"] || ref?.["CAS number"] || undefined;
    const aliases = [
      name,
      ref?.["ReferenceSubstanceName"],
      ref?.["PARAM NAME"],
      ref?.["COM NAME [EFSA OFT2.0]"],
      ref?.["SUB NAME [EFSA OFT2.0]"],
      ref?.["CAS name"],
    ].filter(Boolean);
    const dossier = dossierByUuid.get(dossierUuidByDocument.get(row["Document UUID"]));
    const base = {
      substance: String(name),
      normalizedName: normalizeName(name),
      aliases: [...new Set(aliases.map(normalizeName).filter(Boolean))],
      casNumber: casNumber ? String(casNumber) : undefined,
      eNumber: extractENumber(name) || aliases.map(extractENumber).find(Boolean),
      sourceTitle: dossier?.["LiteratureReference.EFSAOutputTitle"] || undefined,
      sourceUrl: doiUrl(dossier),
      year: yearFromDossier(dossier),
    };

    const candidates = [
      {
        kind: "ADI",
        value: pickValue(
          row,
          "HumanHealthHazardCharacteristics.AcceptableDailyIntake.Adi.lowerValue",
          "HumanHealthHazardCharacteristics.AcceptableDailyIntake.Adi.upperValue",
        ),
        unit: row["HumanHealthHazardCharacteristics.AcceptableDailyIntake.Adi.Unit"],
        population: row["HumanHealthHazardCharacteristics.AcceptableDailyIntake.Population"],
      },
      {
        kind: "ARfD",
        value: pickValue(
          row,
          "HumanHealthHazardCharacteristics.AcuteReferenceDose.Arfd.lowerValue",
          "HumanHealthHazardCharacteristics.AcuteReferenceDose.Arfd.upperValue",
        ),
        unit: row["HumanHealthHazardCharacteristics.AcuteReferenceDose.Arfd.Unit"],
        population: row["HumanHealthHazardCharacteristics.AcuteReferenceDose.Population"],
      },
      {
        kind: otherKind(row),
        value: pickValue(
          row,
          "HumanHealthHazardCharacteristics.OtherReferenceValues.RefValue.lowerValue",
          "HumanHealthHazardCharacteristics.OtherReferenceValues.RefValue.upperValue",
        ),
        unit: row["HumanHealthHazardCharacteristics.OtherReferenceValues.RefValue.Unit"],
        population: row["HumanHealthHazardCharacteristics.OtherReferenceValues.Population"],
      },
    ];

    for (const candidate of candidates) {
      if (!candidate.kind || candidate.value === null || candidate.value <= 0) continue;
      const population = candidate.population ? String(candidate.population).toLowerCase() : undefined;
      if (population && !HUMAN_POPULATIONS.has(population)) continue;
      const normalized = normalizeUnit(candidate.value, candidate.unit);
      if (normalized.mgPerKgBwPerDay === undefined && normalized.mgPerDay === undefined) continue;
      push({
        ...base,
        kind: candidate.kind,
        value: candidate.value,
        unit: String(candidate.unit).replace(/Â/g, ""),
        ...normalized,
        population,
      });
    }
  }

  return [...byKey.values()];
}

/** Preference order for the calculator's default reference. */
export const KIND_PREFERENCE = { ADI: 0, TDI: 1, TWI: 2, PTWI: 2, UL: 3, ARfD: 4 };
