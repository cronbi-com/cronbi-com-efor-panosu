import { parseDecimal, divideRounded } from "./money.ts";
import { DomainError, requireText, validateMonth } from "./validation.ts";
import type {
  PaymentParameters,
  PaymentOptions,
  PaymentResult,
} from "./types.ts";

/** Saf hesap: ağ, saat, kayıt ya da kullanıcı kimliği bilmez. */
export function calculatePayment(
  hours: string,
  parameters: PaymentParameters,
  options: PaymentOptions = {},
): PaymentResult {
  const worked = parseDecimal(hours);
  const target = parseDecimal(parameters.targetHours);
  const lowerPercent = parseDecimal(parameters.lowerTolerancePercent);
  const upperPercent = parseDecimal(parameters.upperTolerancePercent);
  const rate = parseDecimal(parameters.hourlyRate);
  const fixed = parseDecimal(parameters.fixedFee);
  const vat = parseDecimal(parameters.vatPercent);
  if (target === 0n || lowerPercent > 10000n)
    throw new DomainError("invalid_payment_parameters");
  if (parameters.fixedFeeMode !== "net" && parameters.fixedFeeMode !== "gross")
    throw new DomainError("invalid_fee_mode");
  const contracted =
    parameters.fixedFeeMode === "gross"
      ? divideRounded(fixed * 10000n, 10000n + vat)
      : fixed;
  const conversionDifference =
    parameters.fixedFeeMode === "gross"
      ? contracted + divideRounded(contracted * vat, 10000n) - fixed
      : 0n;
  const lower = divideRounded(target * (10000n - lowerPercent), 10000n);
  const upper = divideRounded(target * (10000n + upperPercent), 10000n);
  const status =
    worked === 0n
      ? "zero"
      : worked < lower
        ? "below"
        : worked > upper
          ? "above"
          : "within";
  const difference =
    status === "below"
      ? worked - lower
      : status === "above"
        ? worked - upper
        : 0n;
  const applied = worked === 0n ? 0n : contracted;
  const effort = divideRounded(difference * rate, 100n);
  let adjustment = 0n;
  const seen = new Set<string>();
  if (options.month !== undefined) validateMonth(options.month);
  for (const item of options.adjustments ?? []) {
    const id = requireText(item.id);
    if (seen.has(id)) throw new DomainError("duplicate_adjustment");
    seen.add(id);
    const amount = parseDecimal(item.amountNet);
    const source = validateMonth(item.sourceMonth);
    const destination = validateMonth(item.targetMonth);
    if (
      !options.month ||
      destination !== options.month ||
      source >= destination ||
      amount === 0n ||
      item.agreed !== true ||
      !item.reason?.trim()
    )
      throw new DomainError("invalid_adjustment");
    if (item.direction !== "credit" && item.direction !== "debit")
      throw new DomainError("invalid_adjustment");
    adjustment += item.direction === "credit" ? amount : -amount;
  }
  const service = applied + effort;
  const total = service + adjustment;
  const tax = divideRounded(total * vat, 10000n);
  return {
    status,
    hoursUnits: String(worked),
    targetHourUnits: String(target),
    lowerHourUnits: String(lower),
    upperHourUnits: String(upper),
    completionBasisPoints: String(divideRounded(worked * 10000n, target)),
    differenceHourUnits: String(difference),
    hourlyRateCents: String(rate),
    contractedFixedNetCents: String(contracted),
    requestedFixedGrossCents:
      parameters.fixedFeeMode === "gross" ? String(fixed) : null,
    fixedConversionRoundingCents: String(conversionDifference),
    appliedFixedNetCents: String(applied),
    effortDifferenceCents: String(effort),
    serviceNetCents: String(service),
    adjustmentNetCents: String(adjustment),
    totalNetCents: String(total),
    vatBasisPoints: String(vat),
    vatCents: String(tax),
    totalGrossCents: String(total + tax),
    blockers: [
      ...(total < 0n ? ["negative_total" as const] : []),
      ...(conversionDifference !== 0n
        ? ["fixed_conversion_rounding" as const]
        : []),
    ],
  };
}
