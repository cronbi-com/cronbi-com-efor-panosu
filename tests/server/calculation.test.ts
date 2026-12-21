import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../fixtures/server-state.ts";
import { computeReview, boardResponse } from "../../src/server/calculation.ts";
import { item, snapshot } from "../fixtures/tasks.ts";

test("çalışan cevabı ham kaynak ve gelecekteki parametreleri taşımaz", () => {
  const result = computeReview(state(), "2026-12");
  const body = boardResponse(result, "ongoing");
  const invoice = body.people[0]!.invoice;
  assert.equal(Object.hasOwn(body, "inputs"), false);
  assert.equal(Object.hasOwn(invoice, "totalNetCents"), false);
  assert.equal(Object.hasOwn(invoice, "effortDifferenceCents"), false);
  assert.equal(body.people[0]!.tasks.hoursUnits, "300");
  assert.equal(body.sourceSyncedAt, "2027-01-31T21:30:00+00:00");
  assert.equal(invoice.hourlyRateCents, "28000");
  assert.equal(invoice.vatBasisPoints, "2000");
  assert.equal(
    "contractedFixedGrossCents" in invoice && invoice.contractedFixedGrossCents,
    "8640000",
  );
  const task = body.people[0]!.tasks.counted[0]!;
  assert.equal(task.size, "S");
  assert.equal(task.stateName, "Done");
  assert.equal(task.stateGroup, "completed");
  assert.equal(task.startDate, "2026-12-01");
  assert.equal(task.targetDate, "2026-12-05");
  assert.equal(task.doneDate, "2026-12-05");
});
test("tamamlanan hesap ilgili engelleri ve görev kimliklerini taşır", () => {
  const s = state();
  s.currentMonth = "2026-12";
  s.migrationReady = false;
  s.sourceStatus = "failed";
  const result = computeReview(s, "2026-12");
  assert.deepEqual(result.blockers, [
    "source_not_ready",
    "migration_not_ready",
    "month_not_ended",
  ]);
  assert.equal(result.countedTaskKeys.length, 1);
});
test("ay içi fazla efor taslağı net/KDV/brüt döner; kesinti veya nihai toplam açıklanmaz", () => {
  const s = state();
  s.source = snapshot(
    ...Array.from({ length: 26 }, (_, i) =>
      item(String(i + 1), { labels: [{ name: "L" }] }),
    ),
  );
  const result = computeReview(s, "2026-12");
  const invoice = boardResponse(result, "ongoing").people[0]!.invoice;
  assert.equal(
    "excessDraftNetCents" in invoice && invoice.excessDraftNetCents,
    "392000",
  );
  assert.equal(
    "excessDraftVatCents" in invoice && invoice.excessDraftVatCents,
    "78400",
  );
  assert.equal(
    "excessDraftGrossCents" in invoice && invoice.excessDraftGrossCents,
    "470400",
  );
  assert.equal(Object.hasOwn(invoice, "totalGrossCents"), false);
  assert.equal(Object.hasOwn(invoice, "effortDifferenceCents"), false);
});
test("kadro dışında kalan kişinin düzeltmesi sessizce atlanıp ay kapatılamaz", () => {
  const s = state();
  s.adjustments.push({
    id: "adjustment-a",
    member_id: "inactive-person",
    source_month: "2026-11",
    target_month: "2026-12",
    amount_net: "100",
    direction: "credit",
    reason: "Geçmiş fark",
    agreed: true,
  });
  const result = computeReview(s, "2026-12");
  assert.ok(
    result.blockers.includes("adjustment-a:adjustment_member_not_active"),
  );
});
test("önceki kapalı ayda görülen etiketsiz kayıt her ay yeniden eksik boy engeli oluşturmaz", () => {
  const s = state();
  s.periods[1] = { month: "2026-12", format: "v2", status: "closed" };
  s.periods.push({ month: "2027-01", format: "v2", status: "open" });
  s.source = snapshot(item("1", { labels: [] }));
  s.seenUnrated = [
    {
      taskKey: JSON.stringify(["project-example", "1"]),
      memberId: "person-a",
      month: "2026-12",
    },
  ];
  const previous = computeReview(s, "2027-01");
  assert.deepEqual(previous.blockers, []);
  assert.equal(previous.people[0]!.tasks.missingSize.length, 0);
  s.source = snapshot(
    item("1", { labels: [] }),
    item("2", { labels: [], target_date: "2027-01-05" }),
  );
  assert.ok(
    computeReview(s, "2027-01").blockers.some((b) =>
      b.endsWith(":missing_size"),
    ),
  );
});
