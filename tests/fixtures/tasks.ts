export const source = {
  projectId: "project-example",
  codePrefix: "TASK",
  states: {
    done: { name: "Done", group: "completed" },
    released: { name: "Released", group: "completed" },
    progress: { name: "In Progress", group: "started" },
    todo: { name: "Todo", group: "unstarted" },
    ice: { name: "Icebox", group: "backlog" },
    sprint: { name: "Sprint Backlog", group: "backlog" },
    cancelled: { name: "Cancelled", group: "cancelled" },
  },
  labels: { "label-s": "S" },
  members: ["person-a", "person-b", "excluded"],
} as const;
export function item(id: string, changes: Record<string, unknown> = {}) {
  return {
    id,
    sequence_id: Number(id) || 1,
    name: `Örnek ${id}`,
    state: "done",
    assignees: ["person-a"],
    labels: [{ name: "S" }],
    start_date: "2026-12-01",
    target_date: "2026-12-05",
    completed_at: "2026-12-05T09:00:00Z",
    parent: null,
    ...changes,
  };
}
export function snapshot(...items: readonly unknown[]) {
  return { ...source, items };
}
export const context = {
  periods: [
    { month: "2026-11", status: "closed" },
    { month: "2026-12", status: "open" },
    { month: "2027-01", status: "open" },
  ],
  paidTaskKeys: [],
  excludedMemberIds: ["excluded"],
} as const;
