/** Dış girdilerde sessiz varsayım yerine açık, veri içermeyen hata kodları. */
export class DomainError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = "DomainError";
    this.code = code;
  }
}
export function requireText(value: unknown, code = "invalid_text"): string {
  if (typeof value !== "string" || !value.trim()) throw new DomainError(code);
  return value;
}
export function validateMonth(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) ||
    value < "1900-01" ||
    value > "9999-12"
  ) {
    throw new DomainError("invalid_month");
  }
  return value;
}
export function validateDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new DomainError("invalid_date");
  validateMonth(value.slice(0, 7));
  const date = new Date(`${value}T00:00:00Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new DomainError("invalid_date");
  return value;
}
export function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new DomainError("invalid_record");
  return value as Record<string, unknown>;
}
