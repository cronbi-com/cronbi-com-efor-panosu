import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../fixtures/server-state.ts";
import { computeReview, boardResponse } from "../../src/server/calculation.ts";

test("çalışan cevabı ham kaynak ve gelecekteki parametreleri taşımaz", () => {
  const result = computeReview(state(), "2026-12");
  const body = boardResponse(result, "ongoing");
  const invoice = body.people[0]!.invoice;
  assert.equal(Object.hasOwn(body, "inputs"), false);
  assert.equal(Object.hasOwn(invoice, "totalNetCents"), false);
  assert.equal(Object.hasOwn(invoice, "effortDifferenceCents"), false);
  assert.equal(body.people[0]!.tasks.hoursUnits, "300");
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
