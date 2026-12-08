import { decimalFromUnits, parseMoneyInput } from "../domain/money.ts";
import { validateMonth } from "../domain/validation.ts";

export function esc(value: unknown): string {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
}
export function units(value: string): string {
  const integer = BigInt(value),
    negative = integer < 0n;
  const absolute = negative ? -integer : integer;
  return `${negative ? "−" : ""}${(absolute / 100n).toLocaleString("tr-TR")}${
    absolute % 100n
      ? `,${String(absolute % 100n)
          .padStart(2, "0")
          .replace(/0$/, "")}`
      : ""
  }`;
}
export function money(value: string): string {
  const integer = BigInt(value),
    absolute = integer < 0n ? -integer : integer;
  return `${integer < 0n ? "−" : ""}${(absolute / 100n).toLocaleString("tr-TR")},${String(absolute % 100n).padStart(2, "0")} TL`;
}
export const decimalInput = (value: string): string =>
  decimalFromUnits(parseMoneyInput(value));
export const moneyInput = (value: string): string =>
  money(value).replace(/ TL$/, "").replace(/^−/, "-");
export function monthName(month: string): string {
  validateMonth(month);
  return new Intl.DateTimeFormat("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T12:00:00Z`));
}
export function nextMonth(month: string): string {
  validateMonth(month);
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 7);
}
export function dateTime(value: string | null): string {
  if (!value) return "Henüz başarılı aktarım yok";
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("tr-TR", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Europe/Istanbul",
      }).format(date)
    : "Tarih bilgisi yok";
}
export function csv(rows: readonly (readonly unknown[])[]): string {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((raw) => {
            let text = String(raw ?? "");
            if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = "'" + text;
            return `"${text.replaceAll('"', '""')}"`;
          })
          .join(";"),
      )
      .join("\r\n")
  );
}
