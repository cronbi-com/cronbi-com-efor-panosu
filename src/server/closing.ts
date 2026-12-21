import { normalizeSnapshot, taskAncestry } from "../domain/tasks.ts";
import { record, requireText, DomainError } from "../domain/validation.ts";
import { computeReview } from "./calculation.ts";
import type { StoredState } from "./state.ts";
import type { Repository } from "./repository.ts";
import { ServiceError } from "./repository.ts";
import { completedMonth, createPeriodSelector } from "../domain/periods.ts";

export function closingTasks(state: StoredState, month: string) {
  const review = computeReview(state, month);
  const normalized = normalizeSnapshot(state.source);
  const ancestry = taskAncestry(normalized.tasks);
  const keys = new Set(
    review.ledger.people.flatMap((p) =>
      [...p.counted, ...p.needsSizing, ...p.missingSize]
        .filter((t) => t.stateGroup === "completed" && !t.parentSuppressed)
        .map((t) => t.taskKey),
    ),
  );
  for (const c of review.ledger.controls) if (c.blocking) keys.add(c.taskKey);
  const exclusions = new Map(
    (state.taskExclusions ?? []).map((e) => [e.task_key, e]),
  );
  const choosePeriod = createPeriodSelector(state.periods);
  const firstOpen = state.periods
    .filter((p) => p.status === "open")
    .map((p) => p.month)
    .sort()[0];
  const paid = new Set(state.paidTaskKeys);
  const settled = new Set(state.settledExcludedTaskKeys ?? []);
  for (const e of state.taskExclusions ?? [])
    if (e.enabled) keys.add(e.task_key);
  return normalized.tasks
    .filter((t) => {
      if (
        !keys.has(t.key) ||
        t.group !== "completed" ||
        paid.has(t.key) ||
        settled.has(t.key)
      )
        return false;
      if (!t.assigneeIds.length && t.size.kind === "missing") return false;
      const sourceMonth = completedMonth(t.group, t.targetDate, t.doneDate);
      return sourceMonth === null
        ? firstOpen === month
        : choosePeriod(sourceMonth, false).month === month;
    })
    .map((task) => ({
      ...task,
      sourceMonth: completedMonth(task.group, task.targetDate, task.doneDate),
      late:
        choosePeriod(
          completedMonth(task.group, task.targetDate, task.doneDate),
          false,
        ).kind === "late",
      ancestors: ancestry.get(task.id)!,
      exclusion: exclusions.get(task.key),
      settled: (state.settledExcludedTaskKeys ?? []).includes(task.key),
      reasons:
        review.ledger.controls.find((c) => c.taskKey === task.key && c.blocking)
          ?.reasons ?? [],
      labels: sourceLabelIds(state.source, task.key),
      owners: task.assigneeIds.map(
        (id) =>
          state.staff.find((p) => p.member_id === id)?.display_name ??
          "Kadro dışı hesap",
      ),
    }));
}

/** Etiket kimliği olmayan veya belirsiz kaynak, yazma isteğine dönüştürülmez. */
export function sourceLabelIds(source: unknown, key: string): string[] {
  const input = record(source),
    identity = JSON.parse(key) as string[];
  const row = (input.items as unknown[])
    .map(record)
    .find((i) => i.id === identity[1]);
  if (!row || identity[0] !== input.projectId)
    throw new DomainError("invalid_task_selection");
  const labels = record(input.labels);
  return [
    ...new Set(
      (row.labels as unknown[]).map((label) => {
        if (typeof label === "string") return requireText(label);
        const value = record(label);
        if (typeof value.id === "string") return value.id;
        const matches = Object.keys(labels).filter(
          (id) => labels[id] === value.name,
        );
        if (matches.length !== 1) throw new DomainError("invalid_labels");
        return matches[0]!;
      }),
    ),
  ].sort();
}

export function isClosePrepared(state: StoredState, month: string) {
  return (
    state.sourceStatus === "success" &&
    Boolean(state.sourceRunId) &&
    (state.closePreparations ?? []).some((p) => {
      if (p.month !== month || p.sourceRunId !== state.sourceRunId)
        return false;
      if (month >= state.currentMonth) return true;
      if (!p.startedAt || !Number.isFinite(Date.parse(p.startedAt)))
        return false;
      const parts = new Intl.DateTimeFormat("en", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
      }).formatToParts(new Date(p.startedAt));
      const startedMonth = `${parts.find((part) => part.type === "year")!.value}-${parts.find((part) => part.type === "month")!.value}`;
      return startedMonth > month;
    }) &&
    !(state.sizingOperations ?? []).some(
      (o) => o.status === "writing" || o.status === "uncertain",
    )
  );
}

export async function prepareClosing(
  db: Repository,
  refresh: ((key: string) => Promise<unknown>) | undefined,
  actor: string,
  month: string,
  revision: string,
  key: string,
) {
  if (!refresh) throw new ServiceError("source_not_configured", 503);
  await db.rpc("efor_begin_close", {
    actor,
    expected_revision: revision,
    target_month: month,
    request_key: key,
  });
  await refresh(key);
  await db.rpc("efor_complete_close", {
    actor,
    target_month: month,
    request_key: key,
  });
  return db.rpc<StoredState>("efor_state", { actor, admin_only: true });
}
