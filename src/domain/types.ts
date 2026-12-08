/** Ondalık girişler noktalı dizge, sonuç tutarları tam kuruş dizgesidir. */
export interface PaymentParameters {
  readonly targetHours: string;
  readonly lowerTolerancePercent: string;
  readonly upperTolerancePercent: string;
  readonly hourlyRate: string;
  readonly fixedFee: string;
  readonly fixedFeeMode: "net" | "gross";
  readonly vatPercent: string;
}
export interface Adjustment {
  readonly id: string;
  readonly sourceMonth: string;
  readonly targetMonth: string;
  readonly amountNet: string;
  readonly direction: "credit" | "debit";
  readonly reason: string;
  readonly agreed: boolean;
}
export interface PaymentOptions {
  readonly month?: string;
  readonly adjustments?: readonly Adjustment[];
}
export interface PaymentResult {
  readonly status: "zero" | "below" | "within" | "above";
  readonly hoursUnits: string;
  readonly targetHourUnits: string;
  readonly lowerHourUnits: string;
  readonly upperHourUnits: string;
  readonly completionBasisPoints: string;
  readonly differenceHourUnits: string;
  readonly hourlyRateCents: string;
  readonly contractedFixedNetCents: string;
  readonly requestedFixedGrossCents: string | null;
  readonly fixedConversionRoundingCents: string;
  readonly appliedFixedNetCents: string;
  readonly effortDifferenceCents: string;
  readonly serviceNetCents: string;
  readonly adjustmentNetCents: string;
  readonly totalNetCents: string;
  readonly vatBasisPoints: string;
  readonly vatCents: string;
  readonly totalGrossCents: string;
  readonly blockers: readonly (
    | "negative_total"
    | "fixed_conversion_rounding"
  )[];
}
