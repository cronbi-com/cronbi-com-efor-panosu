import type { Period } from "./periods.ts";

export type StateGroup =
  | "completed"
  | "started"
  | "unstarted"
  | "backlog"
  | "cancelled";
export interface SizeResult {
  readonly kind: "sized" | "legacy" | "conflict" | "missing";
  readonly size: "S" | "M" | "L" | null;
  readonly hourUnits: string | null;
  readonly legacyLabels: readonly string[];
}
export interface NormalizedTask {
  readonly key: string;
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly group: StateGroup;
  readonly stateName: string;
  readonly assigneeIds: readonly string[];
  readonly labelNames: readonly string[];
  readonly startDate: string | null;
  readonly targetDate: string | null;
  readonly doneDate: string | null;
  readonly parentId: string | null;
  readonly size: SizeResult;
}
export interface TaskLine {
  readonly taskKey: string;
  readonly code: string;
  readonly name: string;
  readonly ancestors?: readonly { code: string; name: string }[];
  readonly sourceMonth: string | null;
  readonly late: boolean;
  readonly hourUnits: string | null;
  readonly sizeKind: SizeResult["kind"];
  readonly parentSuppressed: boolean;
  readonly size: SizeResult["size"];
  readonly stateName: string;
  readonly stateGroup: StateGroup;
  readonly startDate: string | null;
  readonly targetDate: string | null;
  readonly doneDate: string | null;
}
export type ControlReason =
  | "size_conflict"
  | "missing_size"
  | "legacy_size"
  | "unassigned"
  | "unknown_member"
  | "missing_completion_date"
  | "parent_other_assignee";
export interface TaskControl {
  readonly taskKey: string;
  readonly code: string;
  readonly reasons: readonly ControlReason[];
  readonly blocking: boolean;
}
export interface PersonLedger {
  readonly memberId: string;
  readonly hoursUnits: string;
  readonly counted: readonly TaskLine[];
  readonly open: readonly TaskLine[];
  readonly missingSize: readonly TaskLine[];
  readonly needsSizing: readonly TaskLine[];
  readonly parents: readonly TaskLine[];
}
export interface TaskContext {
  readonly periods: readonly Period[];
  readonly paidTaskKeys: readonly string[];
  readonly excludedTaskKeys?: readonly string[];
  readonly requireCompletedSizes?: boolean;
  readonly excludedMemberIds?: readonly string[];
  readonly staffMemberIds?: readonly string[];
  readonly seenUnrated?: readonly {
    readonly taskKey: string;
    readonly memberId: string;
    readonly month: string;
  }[];
}
export interface MonthlyLedger {
  readonly month: string;
  readonly people: readonly PersonLedger[];
  readonly controls: readonly TaskControl[];
  readonly pendingTaskKeys: readonly string[];
}
