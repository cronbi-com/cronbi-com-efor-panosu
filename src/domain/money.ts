import { DomainError } from "./validation.ts";

/** En çok 24 basamaklık alt birim; Number dönüşümü hiçbir zaman yapılmaz. */
export function parseDecimal(value: string): bigint {
  if (
    typeof value !== "string" ||
    !/^\d+(?:\.\d{1,2})?$/.test(value) ||
    value.length > 26
  ) {
    throw new DomainError("invalid_decimal");
  }
  const [whole = "", fraction = ""] = value.split(".");
  const units = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (units > 999999999999999999999999n)
    throw new DomainError("decimal_out_of_range");
  return units;
}

/** UI girişi: 1250.50, 1250,50, 1.250,50. İngilizce binlik/ondalık karışımı reddedilir. */
export function parseMoneyInput(value: string): bigint {
  if (typeof value !== "string") throw new DomainError("invalid_money_input");
  const clean = value.trim();
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(clean))
    return parseDecimal(clean.replaceAll(".", "").replace(",", "."));
  if (/^\d+(?:,\d{1,2})?$/.test(clean))
    return parseDecimal(clean.replace(",", "."));
  return parseDecimal(clean);
}

export function divideRounded(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new DomainError("invalid_denominator");
  const sign = numerator < 0n ? -1n : 1n;
  const absolute = numerator < 0n ? -numerator : numerator;
  return sign * ((absolute + denominator / 2n) / denominator);
}

export function decimalFromUnits(units: bigint): string {
  const magnitude = units < 0n ? -units : units;
  return `${units < 0n ? "-" : ""}${magnitude / 100n}.${(magnitude % 100n).toString().padStart(2, "0")}`;
}
