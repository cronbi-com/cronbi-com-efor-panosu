import type { StoredState } from "../../src/server/state.ts";
import { snapshot, item } from "./tasks.ts";
import { exampleParameters } from "./payment-cases.ts";

export function state(): StoredState {
  return {
    revision: "5",
    currentMonth: "2027-02",
    sourceStatus: "success",
    sourceRunId: "11111111-1111-4111-8111-111111111111",
    sourceSyncedAt: "2027-01-31T21:30:00+00:00",
    migrationReady: true,
    source: snapshot(item("1")),
    staff: [
      {
        member_id: "person-a",
        display_name: "Örnek Çalışan",
        active_from: "2026-12",
        inactive_from: null,
        excluded: false,
      },
    ],
    titles: [],
    parameters: [
      {
        id: "d",
        scope: "default",
        scope_ref: "",
        effective_month: "2026-12",
        revision: 1,
        values: exampleParameters,
      },
      {
        id: "r",
        scope: "rules",
        scope_ref: "",
        effective_month: "2026-12",
        revision: 1,
        values: {
          targetHours: "200",
          lowerTolerancePercent: "10",
          upperTolerancePercent: "10",
        },
      },
    ],
    assignments: [],
    periods: [
      { month: "2026-11", format: "v1", status: "closed" },
      { month: "2026-12", format: "v2", status: "open" },
    ],
    adjustments: [],
    paidTaskKeys: [],
    seenUnrated: [],
  };
}
