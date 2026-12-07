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
