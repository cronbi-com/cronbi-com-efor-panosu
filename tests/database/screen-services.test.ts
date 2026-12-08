import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryDatabase, seed, ADMIN, EMPLOYEE } from "./support.ts";
import type { StoredState } from "../../src/server/state.ts";
import { computeReview } from "../../src/server/calculation.ts";
import {
  describeSettingPreview,
  type SettingPreview,
} from "../../src/server/settings.ts";

const fees = {
  hourlyRate: "300",
  fixedFee: "80000",
  fixedFeeMode: "net",
  vatPercent: "20",
};

test("yanıt kaybından sonra aynı kayıt kimliğiyle tekrar title veya düzeltme çoğalmaz", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    const titleId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const adjustmentId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    for (const command of [
      {
        type: "save_title_with_fees",
        id: titleId,
        name: "Repeatable title",
        effectiveMonth: "2026-12",
        values: fees,
      },
      {
        type: "save_adjustment",
        id: adjustmentId,
        memberId: "person-a",
        sourceMonth: "2026-11",
        targetMonth: "2026-12",
        amountNet: "100",
        direction: "credit",
        reason: "Lost response retry",
        agreed: true,
      },
    ]) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const state = await rpc.rpc<StoredState>("efor_state", {
          actor: ADMIN,
        });
        await rpc.rpc("efor_admin_command", {
          actor: ADMIN,
          expected_revision: state.revision,
          command,
        });
      }
    }
    const result = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.equal(result.titles.length, 1);
    assert.equal(result.adjustments.length, 1);
    assert.equal(
      computeReview(result, "2026-12").people.find(
        (p) => p.memberId === "person-a",
      )!.invoice.adjustmentNetCents,
      "10000",
    );
  } finally {
    await db.close();
  }
});

test("title adı/bedeller ve toplu atama önizlenir; her kayıt tek sürüm ilerler", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    const initial = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.ok(initial.sourceSyncedAt);
    const command = {
      type: "save_title_with_fees",
      name: "Level A",
      effectiveMonth: "2026-12",
      values: fees,
    };
    const preview = await rpc.rpc<SettingPreview>("efor_preview_command", {
      actor: ADMIN,
      expected_revision: initial.revision,
      command,
    });
    const described = describeSettingPreview(preview, command);
    assert.equal(described.configurationAfter.titles.length, 1);
    assert.equal(preview.after.titles[0]!.name, "Level A");
    assert.deepEqual(
      preview.after.parameters.find((p) => p.scope === "title")!.values,
      fees,
    );
    const unchanged = await rpc.rpc<StoredState>("efor_state", {
      actor: ADMIN,
    });
    assert.deepEqual(unchanged, initial);
    const saved = await rpc.rpc<{ id: string; revision: string }>(
      "efor_admin_command",
      { actor: ADMIN, expected_revision: initial.revision, command },
    );
    assert.equal(BigInt(saved.revision), BigInt(initial.revision) + 1n);
    const assignment = {
      type: "assign_titles",
      memberIds: ["person-a", "person-b"],
      titleId: saved.id,
      effectiveMonth: "2026-12",
    };
    const assignedPreview = await rpc.rpc<SettingPreview>(
      "efor_preview_command",
      { actor: ADMIN, expected_revision: saved.revision, command: assignment },
    );
    assert.equal(assignedPreview.after.assignments.length, 2);
    assert.equal(
      describeSettingPreview(assignedPreview, assignment).impact!.after[0]!
        .invoice.hourlyRateCents,
      "30000",
    );
    const assigned = await rpc.rpc<{ revision: string }>("efor_admin_command", {
      actor: ADMIN,
      expected_revision: saved.revision,
      command: assignment,
    });
    assert.equal(BigInt(assigned.revision), BigInt(saved.revision) + 1n);
    const after = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.equal(after.assignments.length, 2);
    assert.equal(
      computeReview(after, "2026-12").people[0]!.invoice.hourlyRateCents,
      "30000",
    );
    const events = (
      await db.query<{ event: string }>(
        "select event from efor_private.audit_events where event in ('save_title_with_fees','assign_titles') order by id",
      )
    ).rows;
    assert.deepEqual(
      events.map((row) => row.event),
      ["save_title_with_fees", "assign_titles"],
    );
  } finally {
    await db.close();
  }
});

test("toplu atamada bir kişi hatalıysa ilk kişinin yazması ve audit de geri alınır", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    const initial = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const command = {
      type: "assign_titles",
      memberIds: ["person-a", "zz-unknown"],
      titleId: null,
      effectiveMonth: "2026-12",
    };
    for (const endpoint of ["efor_preview_command", "efor_admin_command"])
      await assert.rejects(
        () =>
          rpc.rpc(endpoint, {
            actor: ADMIN,
            expected_revision: initial.revision,
            command,
          }),
        /invalid_reference/,
      );
    const after = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.deepEqual(after, initial);
    const audit = await db.query<{ n: number }>(
      "select count(*)::int as n from efor_private.audit_events where event='assign_titles'",
    );
    assert.equal(audit.rows[0]!.n, 0);
    for (const memberIds of [[], ["person-a", "person-a"]])
      await assert.rejects(() =>
        rpc.rpc("efor_admin_command", {
          actor: ADMIN,
          expected_revision: initial.revision,
          command: { ...command, memberIds },
        }),
      );
  } finally {
    await db.close();
  }
});

test("kapalı ayda title ücret hatası adı da geri alır; çalışan yeni komutları kullanamaz", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    let s = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const command = {
      type: "save_title_with_fees",
      name: "Before",
      effectiveMonth: "2026-12",
      values: fees,
    };
    const saved = await rpc.rpc<{ id: string }>("efor_admin_command", {
      actor: ADMIN,
      expected_revision: s.revision,
      command,
    });
    s = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const review = await rpc.rpc<{ reviewId: string }>("efor_save_review", {
      actor: ADMIN,
      expected_revision: s.revision,
      target_month: "2026-12",
      computed_payload: computeReview(s, "2026-12"),
    });
    await rpc.rpc("efor_finalize", {
      actor: ADMIN,
      expected_revision: s.revision,
      review_id: review.reviewId,
      request_key: crypto.randomUUID(),
      meeting_confirmed: true,
    });
    const before = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    for (const change of [
      { ...command, id: saved.id, name: "After" },
      { ...command, name: "New invalid title" },
    ])
      await assert.rejects(
        () =>
          rpc.rpc("efor_admin_command", {
            actor: ADMIN,
            expected_revision: before.revision,
            command: change,
          }),
        /closed_effective_period/,
      );
    assert.deepEqual(await rpc.rpc("efor_state", { actor: ADMIN }), before);
    for (const change of [
      command,
      {
        type: "assign_titles",
        memberIds: ["person-a"],
        titleId: null,
        effectiveMonth: "2027-01",
      },
    ])
      await assert.rejects(
        () =>
          rpc.rpc("efor_admin_command", {
            actor: EMPLOYEE,
            expected_revision: before.revision,
            command: change,
          }),
        /forbidden/,
      );
  } finally {
    await db.close();
  }
});
