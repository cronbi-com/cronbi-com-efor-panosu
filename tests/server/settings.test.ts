import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../fixtures/server-state.ts";
import { describeSettingPreview } from "../../src/server/settings.ts";

test("çalışan tanımı ay sonu ve devam eden bütün açık dönemlerde karşılaştırılır", () => {
  const before = state();
  before.periods.push({ month: "2027-01", format: "v2", status: "open" });
  const after = structuredClone(before);
  after.staff[0]!.excluded = true;
  const result = describeSettingPreview(
    {
      revision: before.revision,
      before,
      after,
      proposed: { id: null, revision: "6" },
    },
    { type: "save_staff", memberId: "person-a", excluded: true },
  );
  assert.equal(result.month, "2026-12");
  assert.deepEqual(
    result.impacts.map((entry) => entry.month),
    ["2026-12", "2027-01"],
  );
  assert.equal(result.impacts[0]!.before[0]!.displayName, "Örnek Çalışan");
  assert.equal(result.impacts[0]!.after.length, 0);
});
test("düzeltme silme hedef ayı; ay taşıma ise iki açık ayı birden önizler", () => {
  const before = state();
  before.periods.push({ month: "2027-01", format: "v2", status: "open" });
  before.adjustments.push({
    id: "adjust",
    member_id: "person-a",
    source_month: "2026-11",
    target_month: "2026-12",
    amount_net: "100",
    direction: "credit",
    reason: "Test",
    agreed: true,
  });
  const removed = structuredClone(before);
  removed.adjustments = [];
  const deleted = describeSettingPreview(
    {
      revision: "5",
      before,
      after: removed,
      proposed: { id: "adjust", revision: "6" },
    },
    { type: "delete_adjustment", id: "adjust" },
  );
  assert.equal(deleted.month, "2026-12");
  assert.equal(deleted.impact!.before[0]!.invoice.adjustmentNetCents, "10000");
  assert.equal(deleted.impact!.after[0]!.invoice.adjustmentNetCents, "0");
  const moved = structuredClone(before);
  moved.adjustments[0]!.target_month = "2027-01";
  const result = describeSettingPreview(
    {
      revision: "5",
      before,
      after: moved,
      proposed: { id: "adjust", revision: "6" },
    },
    { type: "save_adjustment", id: "adjust", targetMonth: "2027-01" },
  );
  assert.deepEqual(
    result.impacts.map((item) => item.month),
    ["2026-12", "2027-01"],
  );
});
