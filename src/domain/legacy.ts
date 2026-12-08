import {
  DomainError,
  record,
  requireText,
  validateDate,
} from "./validation.ts";

export interface LegacyLine {
  kod: string;
  ad: string;
  durum: string;
  efor: string | null;
  boy?: string | null;
  etiket?: string | null;
  bas?: string | null;
  bit?: string | null;
  done?: string | null;
  cizgi?: [number, number] | null;
}
export interface LegacyPerson {
  id: string;
  ad: string;
  isim: string;
  efor: string;
  sayilan: LegacyLine[];
  gec: LegacyLine[];
  bos: LegacyLine[];
  acik: LegacyLine[];
}
export interface LegacyArchive {
  ay: "2026-11";
  durum: "kesin";
  zaman: string;
  is_gunu: number;
  gunler: { gun: string; hafta_sonu: boolean }[];
  kisiler: Record<string, LegacyPerson>;
  uyarilar: { kod: string; ad: string; neden: string }[];
}
export function legacyDecimal(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 64 ||
    !/^(0|[1-9]\d*)(\.\d+)?$/.test(value)
  )
    throw new DomainError("invalid_legacy_decimal");
  return value;
}
/** Historical numbers remain verbatim. Never run the V2 payment formula on this object. */
export function validateLegacy(input: unknown): LegacyArchive {
  const a = record(input);
  if (a.ay !== "2026-11" || a.durum !== "kesin")
    throw new DomainError("invalid_legacy_period");
  requireText(a.zaman);
  if (
    !Number.isSafeInteger(a.is_gunu) ||
    (a.is_gunu as number) < 1 ||
    (a.is_gunu as number) > 31 ||
    !Array.isArray(a.gunler) ||
    a.gunler.length !== 30
  )
    throw new DomainError("invalid_legacy_calendar");
  const dates = new Set<string>();
  for (const value of a.gunler) {
    const day = record(value),
      date = validateDate(day.gun);
    if (
      !date.startsWith("2026-11-") ||
      dates.has(date) ||
      typeof day.hafta_sonu !== "boolean"
    )
      throw new DomainError("invalid_legacy_calendar");
    dates.add(date);
  }
  for (const [id, value] of Object.entries(record(a.kisiler))) {
    const p = record(value);
    if (p.id !== id) throw new DomainError("invalid_legacy_member");
    requireText(p.ad);
    requireText(p.isim);
    legacyDecimal(p.efor);
    for (const key of ["sayilan", "gec", "bos", "acik"]) {
      const lines = p[key];
      if (!Array.isArray(lines)) throw new DomainError("invalid_legacy_lines");
      for (const lineValue of lines) {
        const line = record(lineValue);
        requireText(line.kod);
        requireText(line.ad);
        requireText(line.durum);
        if (line.efor !== null) legacyDecimal(line.efor);
        for (const date of [line.bas, line.bit, line.done])
          if (date !== null && date !== undefined) validateDate(date);
        if (
          line.cizgi !== null &&
          line.cizgi !== undefined &&
          (!Array.isArray(line.cizgi) ||
            line.cizgi.length !== 2 ||
            !line.cizgi.every(
              (n) => Number.isInteger(n) && n >= 1 && n <= 30,
            ) ||
            line.cizgi[0] > line.cizgi[1])
        )
          throw new DomainError("invalid_legacy_line");
      }
    }
  }
  if (!Array.isArray(a.uyarilar))
    throw new DomainError("invalid_legacy_controls");
  for (const value of a.uyarilar) {
    const row = record(value);
    requireText(row.kod);
    requireText(row.ad);
    requireText(row.neden);
  }
  return input as LegacyArchive;
}
