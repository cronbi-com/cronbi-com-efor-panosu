import { test } from "node:test";
import assert from "node:assert/strict";
import {
  completedMonth,
  istanbulDate,
  selectPeriod,
} from "../../src/domain/periods.ts";
import { context } from "../fixtures/tasks.ts";

test("İstanbul takvim günü ve yıl sınırı", () => {
  assert.equal(istanbulDate("2026-11-30T20:59:59Z"), "2026-11-30");
  assert.equal(istanbulDate("2026-11-30T21:00:00Z"), "2026-12-01");
  assert.equal(istanbulDate("2026-12-31T21:00:00Z"), "2027-01-01");
  assert.equal(istanbulDate("2027-01-01T00:00:00+03:00"), "2027-01-01");
});
test("bitiş tarihi önceliklidir; başlangıç ay seçmez", () => {
  assert.equal(
    completedMonth("completed", "2026-12-05", "2027-01-01"),
    "2026-12",
  );
  assert.equal(completedMonth("started", "2026-12-05", "2027-01-01"), null);
  assert.equal(completedMonth("completed", null, "2027-01-01"), "2027-01");
  assert.equal(completedMonth("completed", null, null), null);
});
for (const input of [
  "2026-02-30T00:00:00Z",
  "2026-12-01T24:01:00Z",
  "2026-12-01T00:00:00",
  "invalid",
]) {
  test(`hatalı veya saat dilimsiz completed_at: ${input}`, () =>
    assert.throws(() => istanbulDate(input)));
}
test("iki açık ayda geç iş yalnız ilk açık aya atanır", () => {
  assert.deepEqual(selectPeriod("2026-11", context.periods, false), {
    kind: "late",
    month: "2026-12",
  });
  assert.deepEqual(selectPeriod("2026-12", context.periods, false), {
    kind: "current",
    month: "2026-12",
  });
  assert.deepEqual(selectPeriod("2026-12", context.periods, true), {
    kind: "paid",
    month: null,
  });
  assert.deepEqual(selectPeriod("2026-10", context.periods, false), {
    kind: "before_start",
    month: null,
  });
});
test("kapalı olmayan kaynak ay taşınmaz; açık ay yoksa bekler", () => {
  assert.deepEqual(
    selectPeriod("2026-11", [{ month: "2026-11", status: "closed" }], false),
    { kind: "pending", month: null },
  );
  assert.deepEqual(selectPeriod("2027-02", context.periods, false), {
    kind: "pending",
    month: null,
  });
  assert.deepEqual(selectPeriod(null, context.periods, false), {
    kind: "undated",
    month: null,
  });
  assert.throws(() =>
    selectPeriod("2026-12", [...context.periods, context.periods[1]], false),
  );
  assert.throws(() => selectPeriod("2026-13", context.periods, false));
});
