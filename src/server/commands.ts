import { parseDecimal } from "../domain/money.ts";
import {
  record,
  requireText,
  validateMonth,
  DomainError,
} from "../domain/validation.ts";

export function uuid(value: unknown): string {
  const text = requireText(value);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      text,
    )
  )
    throw new DomainError("invalid_uuid");
  return text;
}
export function revision(value: unknown): string {
  if (typeof value !== "string" || !/^\d{1,19}$/.test(value))
    throw new DomainError("invalid_revision");
  return value;
}
function text(value: unknown, max = 200): string {
  const t = requireText(value);
  if (t.length > max) throw new DomainError("text_too_long");
  return t;
}
function keys(value: Record<string, unknown>, allowed: readonly string[]) {
  if (Object.keys(value).some((key) => !allowed.includes(key)))
    throw new DomainError("unexpected_field");
}
function month(value: unknown): string {
  const result = validateMonth(value);
  if (result < "2026-12") throw new DomainError("not_v2_month");
  return result;
}

function parameterValues(
  scope: string,
  input: unknown,
): Record<string, unknown> {
  const values = record(input);
  const allowed =
    scope === "rules"
      ? ["targetHours", "lowerTolerancePercent", "upperTolerancePercent"]
      : ["hourlyRate", "fixedFee", "fixedFeeMode", "vatPercent"];
  keys(values, allowed);
  if (
    (scope === "default" || scope === "rules") &&
    allowed.some((key) => !Object.hasOwn(values, key))
  )
    throw new DomainError("missing_parameter");
  for (const [key, value] of Object.entries(values)) {
    if (key === "fixedFeeMode") {
      if (
        (value !== "net" && value !== "gross") ||
        !Object.hasOwn(values, "fixedFee")
      )
        throw new DomainError("invalid_fee_mode");
    } else {
      const units = parseDecimal(value as string);
      if (
        (key === "targetHours" && units === 0n) ||
        (key === "lowerTolerancePercent" && units > 10000n)
      )
        throw new DomainError("invalid_payment_parameters");
    }
  }
  return values;
}

export function validateCommand(input: unknown): Record<string, unknown> {
  const c = record(input);
  switch (c.type) {
    case "open_period":
      keys(c, ["type", "month"]);
      return { type: c.type, month: month(c.month) };
    case "save_staff": {
      keys(c, [
        "type",
        "memberId",
        "displayName",
        "activeFrom",
        "inactiveFrom",
        "excluded",
      ]);
      const activeFrom = validateMonth(c.activeFrom);
      const inactiveFrom =
        c.inactiveFrom == null ? null : validateMonth(c.inactiveFrom);
      if (inactiveFrom && inactiveFrom <= activeFrom)
        throw new DomainError("invalid_staff_range");
      if (c.excluded !== undefined && typeof c.excluded !== "boolean")
        throw new DomainError("invalid_boolean");
      return {
        type: c.type,
        memberId: text(c.memberId),
        displayName: text(c.displayName),
        activeFrom,
        inactiveFrom,
        excluded: c.excluded ?? false,
      };
    }
    case "save_title":
      keys(c, ["type", "id", "name"]);
      return {
        type: c.type,
        id: c.id == null ? null : uuid(c.id),
        name: text(c.name),
      };
    case "save_title_with_fees": {
      keys(c, ["type", "id", "name", "effectiveMonth", "values"]);
      return {
        type: c.type,
        id: c.id == null ? null : uuid(c.id),
        name: text(c.name),
        effectiveMonth: month(c.effectiveMonth),
        values: parameterValues("title", c.values),
      };
    }
    case "assign_titles": {
      keys(c, ["type", "memberIds", "titleId", "effectiveMonth"]);
      if (
        !Array.isArray(c.memberIds) ||
        c.memberIds.length === 0 ||
        c.memberIds.length > 200
      )
        throw new DomainError("invalid_member_selection");
      const memberIds = c.memberIds.map((id) => text(id));
      if (new Set(memberIds).size !== memberIds.length)
        throw new DomainError("duplicate_member_selection");
      return {
        type: c.type,
        memberIds: memberIds.sort(),
        titleId: c.titleId == null ? null : uuid(c.titleId),
        effectiveMonth: month(c.effectiveMonth),
      };
    }
    case "assign_title":
      keys(c, ["type", "memberId", "titleId", "effectiveMonth"]);
      return {
        type: c.type,
        memberId: text(c.memberId),
        titleId: c.titleId == null ? null : uuid(c.titleId),
        effectiveMonth: month(c.effectiveMonth),
      };
    case "save_parameter": {
      keys(c, ["type", "scope", "scopeRef", "effectiveMonth", "values"]);
      const scope = text(c.scope);
      if (!["default", "rules", "title", "personal"].includes(scope))
        throw new DomainError("invalid_scope");
      const scopeRef =
        scope === "title"
          ? uuid(c.scopeRef)
          : scope === "personal"
            ? text(c.scopeRef)
            : "";
      if (
        (scope === "default" || scope === "rules") &&
        c.scopeRef !== undefined &&
        c.scopeRef !== ""
      )
        throw new DomainError("invalid_scope");
      const values = parameterValues(scope, c.values);
      return {
        type: c.type,
        scope,
        scopeRef,
        effectiveMonth: month(c.effectiveMonth),
        values,
      };
    }
    case "save_adjustment": {
      keys(c, [
        "type",
        "id",
        "memberId",
        "sourceMonth",
        "targetMonth",
        "amountNet",
        "direction",
        "reason",
        "agreed",
      ]);
      const sourceMonth = validateMonth(c.sourceMonth),
        targetMonth = month(c.targetMonth);
      if (
        sourceMonth >= targetMonth ||
        parseDecimal(c.amountNet as string) === 0n ||
        c.agreed !== true ||
        (c.direction !== "credit" && c.direction !== "debit")
      )
        throw new DomainError("invalid_adjustment");
      return {
        type: c.type,
        id: c.id == null ? null : uuid(c.id),
        memberId: text(c.memberId),
        sourceMonth,
        targetMonth,
        amountNet: c.amountNet,
        direction: c.direction,
        reason: text(c.reason, 2000),
        agreed: true,
      };
    }
    case "delete_adjustment":
      keys(c, ["type", "id"]);
      return { type: c.type, id: uuid(c.id) };
    default:
      throw new DomainError("unknown_command");
  }
}
