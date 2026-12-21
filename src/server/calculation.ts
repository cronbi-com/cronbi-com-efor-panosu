import type { PaymentResult } from "../domain/types.ts";
import { calculatePayment } from "../domain/payment.ts";
import { resolveParameters } from "../domain/parameters.ts";
import { buildMonthlyLedger, normalizeSnapshot } from "../domain/tasks.ts";
import { decimalFromUnits, divideRounded } from "../domain/money.ts";
import { validateMonth } from "../domain/validation.ts";
import { configurationFromState } from "./state.ts";
import type { StoredState } from "./state.ts";
import { ServiceError } from "./repository.ts";

export function computeReview(state: StoredState, month: string) {
  validateMonth(month);
  if (!state.source) throw new ServiceError("source_not_ready", 409);
  const normalized = normalizeSnapshot(state.source);
  const active = state.staff.filter(
    (person) =>
      !person.excluded &&
      person.active_from <= month &&
      (!person.inactive_from || person.inactive_from > month),
  );
  const inactive = state.staff
    .filter(
      (person) =>
        !active.some((current) => current.member_id === person.member_id),
    )
    .map((person) => person.member_id);
  // Panoya katılım listesi, çalışma alanındaki her hesabı otomatik çalışan yapmaz.
  const source = {
    ...(state.source as Record<string, unknown>),
    members: normalized.members.filter((id) =>
      active.some((person) => person.member_id === id),
    ),
  };
  const ledger = buildMonthlyLedger(source, month, {
    periods: state.periods,
    paidTaskKeys: state.paidTaskKeys,
    staffMemberIds: active.map((person) => person.member_id),
    excludedMemberIds: inactive,
    seenUnrated: state.seenUnrated,
    excludedTaskKeys: [
      ...new Set([
        ...(state.taskExclusions ?? [])
          .filter((row) => row.enabled)
          .map((row) => row.task_key),
        ...(state.settledExcludedTaskKeys ?? []),
      ]),
    ],
    requireCompletedSizes: true,
  });
  const configuration = configurationFromState(state);
  const people = ledger.people.map((person) => {
    const resolved = resolveParameters(configuration, person.memberId, month);
    const adjustments = state.adjustments
      .filter(
        (row) =>
          row.member_id === person.memberId && row.target_month === month,
      )
      .map((row) => ({
        id: row.id,
        sourceMonth: row.source_month,
        targetMonth: row.target_month,
        amountNet: row.amount_net,
        direction: row.direction,
        reason: row.reason,
        agreed: row.agreed,
      }));
    return {
      memberId: person.memberId,
      displayName:
        state.staff.find((row) => row.member_id === person.memberId)
          ?.display_name ?? "Tanınmayan üye",
      titleName:
        state.titles.find((title) => title.id === resolved.titleId)?.name ??
        null,
      ...resolved,
      invoice: calculatePayment(
        decimalFromUnits(BigInt(person.hoursUnits)),
        resolved.parameters,
        { month, adjustments },
      ),
      tasks: person,
    };
  });
  const blockers: string[] = [];
  for (const adjustment of state.adjustments)
    if (
      adjustment.target_month === month &&
      !active.some((person) => person.member_id === adjustment.member_id)
    )
      blockers.push(`${adjustment.id}:adjustment_member_not_active`);
  if (state.sourceStatus !== "success") blockers.push("source_not_ready");
  if (
    (state.sizingOperations ?? []).some(
      (op) => op.status === "writing" || op.status === "uncertain",
    )
  )
    blockers.push("sizing_pending");
  if (!state.migrationReady) blockers.push("migration_not_ready");
  if (month >= state.currentMonth) blockers.push("month_not_ended");
  if (
    state.periods.some(
      (period) => period.status === "open" && period.month < month,
    )
  )
    blockers.push("older_open_period");
  if (!people.length) blockers.push("empty_staff");
  for (const control of ledger.controls)
    if (control.blocking)
      blockers.push(
        ...control.reasons.map((reason) => `${control.taskKey}:${reason}`),
      );
  for (const person of people)
    blockers.push(
      ...person.invoice.blockers.map(
        (reason) => `${person.memberId}:${reason}`,
      ),
    );
  const countedTaskKeys = [
    ...new Set(
      ledger.people.flatMap((person) =>
        person.counted.map((task) => task.taskKey),
      ),
    ),
  ].sort();
  const seenUnrated = ledger.people.flatMap((person) =>
    person.missingSize.map((task) => ({
      taskKey: task.taskKey,
      memberId: person.memberId,
      month,
    })),
  );
  return {
    month,
    inputRevision: state.revision,
    calculationVersion: "v2-core-1",
    people,
    ledger,
    blockers,
    countedTaskKeys,
    seenUnrated,
    sourceRunId: state.sourceRunId,
    sourceSyncedAt: state.sourceSyncedAt,
    excludedTaskKeys: [
      ...new Set([
        ...(state.taskExclusions ?? [])
          .filter((row) => row.enabled)
          .map((row) => row.task_key),
        ...(state.settledExcludedTaskKeys ?? []),
      ]),
    ].sort(),
    inputs: {
      source: state.source,
      configuration,
      staff: state.staff,
      titles: state.titles,
      periods: state.periods,
      adjustments: state.adjustments,
      paidTaskKeys: state.paidTaskKeys,
      seenUnrated: state.seenUnrated,
      taskExclusions: state.taskExclusions ?? [],
    },
  };
}
export type ComputedReview = ReturnType<typeof computeReview>;

function ongoingInvoice(invoice: PaymentResult) {
  const vat = BigInt(invoice.vatBasisPoints);
  const contracted = BigInt(invoice.contractedFixedNetCents);
  const excess =
    BigInt(invoice.effortDifferenceCents) > 0n
      ? BigInt(invoice.effortDifferenceCents)
      : 0n;
  const excessTax = divideRounded(excess * vat, 10000n);
  return {
    hoursUnits: invoice.hoursUnits,
    completionBasisPoints: invoice.completionBasisPoints,
    targetHourUnits: invoice.targetHourUnits,
    lowerHourUnits: invoice.lowerHourUnits,
    upperHourUnits: invoice.upperHourUnits,
    hourlyRateCents: invoice.hourlyRateCents,
    vatBasisPoints: invoice.vatBasisPoints,
    contractedFixedNetCents: invoice.contractedFixedNetCents,
    contractedFixedGrossCents: String(
      contracted + divideRounded(contracted * vat, 10000n),
    ),
    fixedConversionRoundingCents: invoice.fixedConversionRoundingCents,
    excessDraftNetCents: String(excess),
    excessDraftVatCents: String(excessTax),
    excessDraftGrossCents: String(excess + excessTax),
  };
}

/** Ham çekim, gelecekteki parametreler ve yönetici geçmişi çalışan cevabına taşınmaz. */
export function boardResponse(
  payload: ComputedReview,
  phase: "ongoing" | "review" | "final",
) {
  return {
    month: payload.month,
    revision: payload.inputRevision,
    phase,
    sourceSyncedAt: payload.sourceSyncedAt ?? null,
    people: payload.people.map((person) => ({
      memberId: person.memberId,
      displayName: person.displayName,
      titleName: person.titleName,
      tasks: person.tasks,
      invoice:
        phase === "ongoing" ? ongoingInvoice(person.invoice) : person.invoice,
    })),
  };
}
