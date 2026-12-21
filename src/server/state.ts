import type { ParameterConfiguration } from "../domain/parameters.ts";
import type { PaymentParameters } from "../domain/types.ts";
import type { Period } from "../domain/periods.ts";

export interface SizingOperation {
  request_key: string;
  actor_id: string;
  month: string;
  task_key: string;
  size: "S" | "M" | "L";
  expected_labels: string[];
  target_labels: string[];
  status: "writing" | "uncertain" | "verified" | "failed";
  started_at: string;
  finished_at: string | null;
}

export interface StoredState {
  revision: string;
  sourceStatus: "idle" | "running" | "success" | "failed";
  currentMonth: string;
  migrationReady: boolean;
  source: unknown;
  sourceRunId: string | null;
  sourceSyncedAt: string | null;
  staff: {
    member_id: string;
    display_name: string;
    active_from: string;
    inactive_from: string | null;
    excluded: boolean;
  }[];
  titles: { id: string; name: string }[];
  parameters: {
    id: string;
    scope: "default" | "rules" | "title" | "personal";
    scope_ref: string;
    effective_month: string;
    revision: number;
    values: Partial<PaymentParameters>;
  }[];
  assignments: {
    id: string;
    member_id: string;
    title_id: string | null;
    effective_month: string;
    revision: number;
  }[];
  periods: (Period & { format: "v1" | "v2" })[];
  adjustments: {
    id: string;
    member_id: string;
    source_month: string;
    target_month: string;
    amount_net: string;
    direction: "credit" | "debit";
    reason: string;
    agreed: boolean;
  }[];
  paidTaskKeys: string[];
  seenUnrated: { taskKey: string; memberId: string; month: string }[];
  taskExclusions?: {
    task_key: string;
    reason: string;
    enabled: boolean;
    updated_at: string;
    actor_id: string;
  }[];
  settledExcludedTaskKeys?: string[];
  closePreparations?: {
    month: string;
    sourceRunId: string;
    startedAt: string;
  }[];
  sizingOperations?: SizingOperation[];
  planeSizingEnabled?: boolean;
}
export function configurationFromState(
  state: StoredState,
): ParameterConfiguration {
  const versions = (scope: string, reference = "") =>
    state.parameters
      .filter((row) => row.scope === scope && row.scope_ref === reference)
      .map((row) => ({
        id: row.id,
        effectiveMonth: row.effective_month,
        revision: row.revision,
        values: row.values,
      }));
  return {
    defaults: versions("default"),
    rules: versions("rules") as ParameterConfiguration["rules"],
    titles: state.titles.map((title) => ({
      titleId: title.id,
      versions: versions("title", title.id),
    })),
    personal: state.staff.map((person) => ({
      memberId: person.member_id,
      versions: versions("personal", person.member_id),
    })),
    assignments: state.staff.map((person) => ({
      memberId: person.member_id,
      versions: state.assignments
        .filter((row) => row.member_id === person.member_id)
        .map((row) => ({
          id: row.id,
          effectiveMonth: row.effective_month,
          revision: row.revision,
          titleId: row.title_id,
        })),
    })),
  };
}
