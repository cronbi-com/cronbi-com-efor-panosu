import { DomainError, validateDate, validateMonth } from "./validation.ts";

export interface Period {
  readonly month: string;
  readonly status: "open" | "closed";
}
export interface PeriodChoice {
  readonly kind:
    | "current"
    | "late"
    | "paid"
    | "before_start"
    | "pending"
    | "undated";
  readonly month: string | null;
}
export const HISTORY_START = "2026-11";
export const V2_START = "2026-12";

export function validatePeriods(periods: readonly Period[]): void {
  const months = new Set<string>();
  for (const period of periods) {
    const month = validateMonth(period.month);
    if (
      months.has(month) ||
      (period.status !== "open" && period.status !== "closed")
    )
      throw new DomainError("invalid_periods");
    months.add(month);
  }
}

/** Saat dilimsiz timestamp sunucuya göre değişeceğinden kabul edilmez. */
export function istanbulDate(timestamp: string): string {
  if (
    typeof timestamp !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      timestamp,
    )
  )
    throw new DomainError("invalid_timestamp");
  validateDate(timestamp.slice(0, 10));
  const instant = new Date(timestamp);
  if (!Number.isFinite(instant.getTime()))
    throw new DomainError("invalid_timestamp");
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const part = (name: string) =>
    parts.find((value) => value.type === name)!.value;
  return validateDate(`${part("year")}-${part("month")}-${part("day")}`);
}

export function completedMonth(
  group: string,
  targetDate: string | null,
  doneDate: string | null,
): string | null {
  if (targetDate !== null) validateDate(targetDate);
  if (doneDate !== null) validateDate(doneDate);
  return group === "completed"
    ? ((targetDate ?? doneDate)?.slice(0, 7) ?? null)
    : null;
}

/** Dönem haritası bir kez kurulur, görev başına yeniden tarama/sıralama yapılmaz. */
export function createPeriodSelector(
  periods: readonly Period[],
): (sourceMonth: string | null, paid: boolean) => PeriodChoice {
  validatePeriods(periods);
  const statuses = new Map(
    periods.map((period) => [period.month, period.status]),
  );
  const nextOpen = new Map<string, string>();
  let followingOpen: string | undefined;
  for (const period of [...periods].sort((a, b) =>
    b.month.localeCompare(a.month),
  )) {
    if (followingOpen) nextOpen.set(period.month, followingOpen);
    if (period.status === "open" && period.month >= V2_START)
      followingOpen = period.month;
  }
  return (sourceMonth, paid) => {
    if (sourceMonth !== null) validateMonth(sourceMonth);
    if (paid) return { kind: "paid", month: null };
    if (sourceMonth === null) return { kind: "undated", month: null };
    if (sourceMonth < HISTORY_START)
      return { kind: "before_start", month: null };
    const status = statuses.get(sourceMonth);
    if (!status) return { kind: "pending", month: null };
    if (status === "open")
      return sourceMonth >= V2_START
        ? { kind: "current", month: sourceMonth }
        : { kind: "pending", month: null };
    const next = nextOpen.get(sourceMonth);
    return next
      ? { kind: "late", month: next }
      : { kind: "pending", month: null };
  };
}

/** Dönemler tüm pano için seçilir; her ay ayrı geç iş üretmez. */
export function selectPeriod(
  sourceMonth: string | null,
  periods: readonly Period[],
  paid: boolean,
): PeriodChoice {
  return createPeriodSelector(periods)(sourceMonth, paid);
}
