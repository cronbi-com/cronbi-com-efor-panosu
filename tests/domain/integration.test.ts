import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMonthlyLedger, taskKey } from "../../src/domain/tasks.ts";
import { calculatePayment } from "../../src/domain/payment.ts";
import { resolveParameters } from "../../src/domain/parameters.ts";
import { decimalFromUnits } from "../../src/domain/money.ts";
import { snapshot, item, source, context } from "../fixtures/tasks.ts";
import { exampleParameters as defaults } from "../fixtures/payment-cases.ts";

test("görev → dönem → kişi parametresi → ödeme uçtan uca saf akış", () => {
  const input = snapshot(
    ...Array.from({ length: 60 }, (_, i) => item(String(i + 1))),
    item("100", { labels: [{ name: "M" }], target_date: "2026-11-20" }),
    item("101", { labels: [{ name: "L" }] }),
    item("102", { labels: [] }),
    item("103", { state: "progress" }),
    item("104", { assignees: [], labels: [] }),
  );
  const cfg = {
    defaults: [
      { id: "d1", effectiveMonth: "2026-12", revision: 1, values: defaults },
    ],
    rules: [
      {
        id: "r1",
        effectiveMonth: "2026-12",
        revision: 1,
        values: {
          targetHours: "200",
          lowerTolerancePercent: "10",
          upperTolerancePercent: "10",
        },
      },
    ],
    titles: [],
    assignments: [],
    personal: [],
  };
  const c = {
    ...context,
    staffMemberIds: ["person-a", "person-b"],
    paidTaskKeys: [taskKey(source.projectId, "101")],
  };
  const ledger = buildMonthlyLedger(input, "2026-12", c);
  const invoices = ledger.people.map((person) =>
    calculatePayment(
      decimalFromUnits(BigInt(person.hoursUnits)),
      resolveParameters(cfg, person.memberId, "2026-12").parameters,
    ),
  );
  assert.equal(ledger.people[0]!.hoursUnits, "18600"); // 180 + geç iş 6, arşivdeki 9 hariç.
  assert.equal(ledger.people[0]!.missingSize.length, 1);
  assert.deepEqual(ledger.controls, []);
  assert.deepEqual(
    invoices.map((x) => x.totalGrossCents),
    ["8640000", "0"],
  );
  assert.equal(
    buildMonthlyLedger(input, "2027-01", c).people[0]!.hoursUnits,
    "0",
  );
});
