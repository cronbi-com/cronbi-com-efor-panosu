import {
  DomainError,
  record,
  requireText,
  validateDate,
  validateMonth,
} from "./validation.ts";
import {
  completedMonth,
  HISTORY_START,
  istanbulDate,
  createPeriodSelector,
  validatePeriods,
  V2_START,
} from "./periods.ts";
import type {
  ControlReason,
  MonthlyLedger,
  NormalizedTask,
  SizeResult,
  StateGroup,
  TaskContext,
  TaskControl,
  TaskLine,
} from "./task-types.ts";

const HOURS = new Map([
  ["S", "300"],
  ["M", "600"],
  ["L", "900"],
] as const);
const LEGACY = new Set([
  "XS",
  "SM",
  "MD",
  "LG",
  "XL",
  "XXL",
  "T1",
  "T2",
  "T3",
  "T4",
  "T5",
]);
const GROUPS = new Set<StateGroup>([
  "completed",
  "started",
  "unstarted",
  "backlog",
  "cancelled",
]);

export function taskKey(projectId: string, id: string): string {
  return JSON.stringify([requireText(projectId), requireText(id)]);
}
export function classifySize(labels: readonly string[]): SizeResult {
  const normalized = [
    ...new Set(labels.map((label) => requireText(label).trim().toUpperCase())),
  ].sort();
  const sizes = normalized.filter((label): label is "S" | "M" | "L" =>
    HOURS.has(label as "S"),
  );
  const legacyLabels = normalized.filter((label) => LEGACY.has(label));
  if (sizes.length > 1)
    return { kind: "conflict", size: null, hourUnits: null, legacyLabels };
  const size = sizes[0];
  if (size)
    return { kind: "sized", size, hourUnits: HOURS.get(size)!, legacyLabels };
  return {
    kind: legacyLabels.length ? "legacy" : "missing",
    size: null,
    hourUnits: null,
    legacyLabels,
  };
}
function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) throw new DomainError("invalid_list");
  return [...new Set(value.map((item) => requireText(item)))].sort();
}
function optionalDate(value: unknown): string | null {
  return value === null || value === undefined ? null : validateDate(value);
}

/** Tek projeye ait TAM çekim sözleşmesi. Sayfalama ve ağ doğrulaması adaptörün sorumluluğu. */
export function normalizeSnapshot(input: unknown): {
  tasks: NormalizedTask[];
  members: string[];
} {
  const snapshot = record(input);
  const project = requireText(snapshot.projectId);
  const prefix = requireText(snapshot.codePrefix);
  const states = record(snapshot.states);
  const labelMap = record(snapshot.labels);
  const members = stringList(snapshot.members);
  const stateMap = new Map<string, { name: string; group: StateGroup }>();
  for (const [id, value] of Object.entries(states)) {
    requireText(id);
    const state = record(value);
    const group = requireText(state.group) as StateGroup;
    if (!GROUPS.has(group)) throw new DomainError("unknown_state_group");
    stateMap.set(id, { name: requireText(state.name), group });
  }
  for (const [id, name] of Object.entries(labelMap)) {
    requireText(id);
    requireText(name);
  }
  if (!Array.isArray(snapshot.items)) throw new DomainError("invalid_items");
  const byId = new Map<string, NormalizedTask>();
  for (const value of snapshot.items) {
    const raw = record(value);
    const id = requireText(raw.id);
    const state = stateMap.get(requireText(raw.state));
    if (!state) throw new DomainError("unknown_state");
    if (
      !Number.isSafeInteger(raw.sequence_id) ||
      (raw.sequence_id as number) < 1
    )
      throw new DomainError("invalid_sequence_id");
    if (!Array.isArray(raw.labels)) throw new DomainError("invalid_labels");
    const labels = raw.labels.map((label) => {
      const name =
        typeof label === "string" ? labelMap[label] : record(label).name;
      return requireText(name, "unresolved_label").trim();
    });
    const done =
      raw.completed_at === null || raw.completed_at === undefined
        ? null
        : istanbulDate(requireText(raw.completed_at));
    const task: NormalizedTask = {
      key: taskKey(project, id),
      id,
      code: `${prefix}-${raw.sequence_id}`,
      name: requireText(raw.name),
      group: state.group,
      stateName: state.name,
      assigneeIds: stringList(raw.assignees),
      labelNames: [...new Set(labels)].sort(),
      startDate: optionalDate(raw.start_date),
      targetDate: optionalDate(raw.target_date),
      doneDate: done,
      parentId:
        raw.parent === null || raw.parent === undefined
          ? null
          : requireText(raw.parent),
      size: classifySize(labels),
    };
    const previous = byId.get(id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(task))
      throw new DomainError("conflicting_task_duplicate");
    byId.set(id, task);
  }
  // Her kenar bir kez izlenir. Sessiz derinlik kesmesi veya döngüde takılma yok.
  const visited = new Set<string>();
  for (const task of byId.values()) {
    let current: NormalizedTask | undefined = task;
    const path = new Set<string>();
    while (current && !visited.has(current.id)) {
      if (path.has(current.id)) throw new DomainError("cyclic_hierarchy");
      path.add(current.id);
      if (current.parentId === null) break;
      const parent: NormalizedTask | undefined = byId.get(current.parentId);
      if (!parent) throw new DomainError("missing_parent");
      current = parent;
    }
    for (const id of path) visited.add(id);
  }
  return {
    tasks: [...byId.values()].sort((a, b) => a.key.localeCompare(b.key)),
    members,
  };
}

/** Plane hiyerarşisi yalnız gösterim bağlamıdır; süre hesabını değiştirmez. */
export function taskAncestry(tasks: readonly NormalizedTask[]) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const result = new Map<string, readonly { code: string; name: string }[]>();
  for (const task of tasks) {
    const ancestors: { code: string; name: string }[] = [];
    let parentId = task.parentId;
    const visited = new Set([task.id]);
    while (parentId !== null) {
      const parent = byId.get(parentId);
      if (!parent || visited.has(parentId))
        throw new DomainError("invalid_hierarchy");
      visited.add(parentId);
      ancestors.unshift({ code: parent.code, name: parent.name });
      parentId = parent.parentId;
    }
    result.set(task.id, ancestors);
  }
  return result;
}

export function buildMonthlyLedger(
  input: unknown,
  month: string,
  context: TaskContext,
): MonthlyLedger {
  validateMonth(month);
  validatePeriods(context.periods);
  if (
    month < V2_START ||
    !context.periods.some(
      (period) => period.month === month && period.status === "open",
    )
  )
    throw new DomainError("not_open_v2_period");
  const { tasks, members } = normalizeSnapshot(input);
  const ancestry = taskAncestry(tasks);
  const choosePeriod = createPeriodSelector(context.periods);
  const firstOpenMonth = context.periods
    .filter((period) => period.status === "open")
    .map((period) => period.month)
    .sort()[0];
  const memberSet = new Set(members);
  const excluded = new Set(stringList(context.excludedMemberIds ?? []));
  const paid = new Set(stringList(context.paidTaskKeys));
  const excludedTasks = new Set(stringList(context.excludedTaskKeys ?? []));
  const closed = new Set(
    context.periods
      .filter((period) => period.status === "closed")
      .map((period) => period.month),
  );
  const seen = new Set(
    (context.seenUnrated ?? []).map((entry) => {
      validateMonth(entry.month);
      requireText(entry.taskKey);
      requireText(entry.memberId);
      return closed.has(entry.month) && entry.month < month
        ? JSON.stringify([entry.taskKey, entry.memberId])
        : "";
    }),
  );
  const children = new Map<string, Set<string>>();
  for (const task of tasks) {
    if (
      task.parentId !== null &&
      task.group !== "cancelled" &&
      task.group !== "backlog"
    ) {
      if (!children.has(task.parentId)) children.set(task.parentId, new Set());
      for (const id of task.assigneeIds) children.get(task.parentId)!.add(id);
    }
  }
  type MutablePerson = {
    memberId: string;
    hours: bigint;
    counted: TaskLine[];
    open: TaskLine[];
    missingSize: TaskLine[];
    needsSizing: TaskLine[];
    parents: TaskLine[];
  };
  const people = new Map<string, MutablePerson>();
  const person = (memberId: string) => {
    let row = people.get(memberId);
    if (!row) {
      row = {
        memberId,
        hours: 0n,
        counted: [],
        open: [],
        missingSize: [],
        needsSizing: [],
        parents: [],
      };
      people.set(memberId, row);
    }
    return row;
  };
  for (const id of stringList(context.staffMemberIds ?? []))
    if (!excluded.has(id)) person(id);
  const controls: TaskControl[] = [];
  const pending: string[] = [];
  for (const task of tasks) {
    if (
      task.group === "cancelled" ||
      paid.has(task.key) ||
      excludedTasks.has(task.key)
    )
      continue;
    const assignees = task.assigneeIds.filter((id) => !excluded.has(id));
    if (task.assigneeIds.length > 0 && assignees.length === 0) continue;
    // Kişisi ve süre bilgisi olmayan kayıt efor veya kapanış borcu oluşturmaz.
    // Sonraki aktarımda kişi/boy eklenirse normal dönem kurallarıyla değerlendirilir.
    if (!task.assigneeIds.length && task.size.kind === "missing") continue;
    const source = completedMonth(task.group, task.targetDate, task.doneDate);
    const choice = choosePeriod(source, false);
    const completed = task.group === "completed";
    const undated = completed && source === null;
    if (completed && (choice.kind === "pending" || undated))
      pending.push(task.key);
    const openTask =
      task.group === "started" ||
      task.group === "unstarted" ||
      task.stateName === "Sprint Backlog";
    const startMonth = task.startDate?.slice(0, 7);
    const endMonth = task.targetDate?.slice(0, 7);
    const relevant = completed
      ? choice.month === month || (undated && firstOpenMonth === month)
      : openTask &&
        (startMonth === month ||
          endMonth === month ||
          Boolean(endMonth && endMonth >= HISTORY_START && endMonth < month));
    if (!relevant) continue;
    const parentSuppressed = children.has(task.id);
    const hasDuration =
      task.size.kind !== "missing" || context.requireCompletedSizes === true;
    const reasons: ControlReason[] = [];
    if (
      completed &&
      !parentSuppressed &&
      task.size.kind === "missing" &&
      context.requireCompletedSizes &&
      (!assignees.length ||
        assignees.some((id) => !seen.has(JSON.stringify([task.key, id]))))
    )
      reasons.push("missing_size");
    if (!parentSuppressed && task.size.kind === "conflict")
      reasons.push("size_conflict");
    if (!parentSuppressed && task.size.kind === "legacy")
      reasons.push("legacy_size");
    if (hasDuration && assignees.length === 0 && completed)
      reasons.push("unassigned");
    if (hasDuration && assignees.some((id) => !memberSet.has(id)))
      reasons.push("unknown_member");
    if (hasDuration && undated && !parentSuppressed)
      reasons.push("missing_completion_date");
    if (
      parentSuppressed &&
      hasDuration &&
      completed &&
      !task.assigneeIds.some((id) => children.get(task.id)!.has(id))
    )
      reasons.push("parent_other_assignee");
    if (reasons.length)
      controls.push({
        taskKey: task.key,
        code: task.code,
        reasons,
        blocking:
          completed &&
          !parentSuppressed &&
          reasons.some((reason) => reason !== "parent_other_assignee"),
      });
    const line: TaskLine = {
      taskKey: task.key,
      code: task.code,
      name: task.name,
      ancestors: ancestry.get(task.id)!,
      sourceMonth: source,
      late: choice.kind === "late",
      hourUnits: parentSuppressed || undated ? null : task.size.hourUnits,
      sizeKind: task.size.kind,
      parentSuppressed,
      size: task.size.size,
      stateName: task.stateName,
      stateGroup: task.group,
      startDate: task.startDate,
      targetDate: task.targetDate,
      doneDate: task.doneDate,
    };
    for (const id of assignees) {
      if (parentSuppressed) {
        person(id).parents.push(line);
        continue;
      }
      if (task.size.kind === "missing") {
        if (!seen.has(JSON.stringify([task.key, id])))
          person(id).missingSize.push(line);
      } else if (task.size.kind !== "sized") {
        person(id).needsSizing.push(line);
      } else if (!completed) {
        person(id).open.push(line);
      } else if (!undated) {
        const row = person(id);
        row.counted.push(line);
        row.hours += BigInt(task.size.hourUnits!);
      }
    }
  }
  return {
    month,
    people: [...people.values()]
      .sort((a, b) => a.memberId.localeCompare(b.memberId))
      .map(({ hours, ...row }) => ({ ...row, hoursUnits: String(hours) })),
    controls,
    pendingTaskKeys: pending,
  };
}
