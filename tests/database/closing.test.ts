import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryDatabase, seed, ADMIN, EMPLOYEE } from "./support.ts";
import type { Repository } from "../../src/server/repository.ts";
import type { StoredState } from "../../src/server/state.ts";
import { computeReview } from "../../src/server/calculation.ts";
import { prepareClosing, isClosePrepared } from "../../src/server/closing.ts";

const key = JSON.stringify(["project-example", "1"]);
const get = (rpc: Repository) =>
  rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
async function prepare(rpc: Repository) {
  const before = await get(rpc);
  return prepareClosing(
    rpc,
    async (requestKey) => {
      const run = await rpc.rpc<{ id: string }>("efor_begin_import", {
        request_key: requestKey,
      });
      return rpc.rpc("efor_finish_import", {
        run_id: run.id,
        source_payload: before.source,
        error_code: null,
      });
    },
    ADMIN,
    "2026-12",
    before.revision,
    crypto.randomUUID(),
  );
}
async function finalize(rpc: Repository) {
  const state = await get(rpc);
  const review = await rpc.rpc<{ reviewId: string }>("efor_save_review", {
    actor: ADMIN,
    expected_revision: state.revision,
    target_month: "2026-12",
    computed_payload: computeReview(state, "2026-12"),
  });
  return rpc.rpc("efor_finalize", {
    actor: ADMIN,
    review_id: review.reviewId,
    expected_revision: state.revision,
    request_key: crypto.randomUUID(),
    meeting_confirmed: true,
  });
}
test("eski başarılı kaynak tek başına kapanış için yeterli değildir; yeni hazırlıkla kapanabilir", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    await db.exec(
      "delete from efor_private.close_preparations; update efor_private.source_runs set started_at=now()-interval '31 days',finished_at=now()-interval '30 days'",
    );
    assert.deepEqual(computeReview(await get(rpc), "2026-12").blockers, []);
    await assert.rejects(() => finalize(rpc), /close_not_prepared/);
    const state = await prepare(rpc);
    assert.ok(isClosePrepared(state, "2026-12"));
    await finalize(rpc);
    assert.equal(
      (await get(rpc)).periods.find((p) => p.month === "2026-12")!.status,
      "closed",
    );
  } finally {
    await db.close();
  }
});
test("önceki başarılı aktarımın anahtarı yeni hazırlıkmış gibi kullanılamaz", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db),
      s = await get(rpc);
    const request = (
      await db.query<{ request_key: string }>(
        "select request_key from efor_private.source_runs where id=$1",
        [s.sourceRunId],
      )
    ).rows[0]!.request_key;
    await assert.rejects(
      () =>
        rpc.rpc("efor_begin_close", {
          actor: ADMIN,
          expected_revision: s.revision,
          target_month: "2026-12",
          request_key: request,
        }),
      /idempotency_conflict/,
    );
  } finally {
    await db.close();
  }
});
test("ay bitmeden yapılan hazırlık sonraki ayda kesinleştirme için kullanılamaz", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    await db.exec(
      "update efor_private.close_preparations set started_at='2026-12-31T20:59:59Z'",
    );
    assert.equal(isClosePrepared(await get(rpc), "2026-12"), false);
    await assert.rejects(() => finalize(rpc), /close_not_prepared/);
    await prepare(rpc);
    assert.equal(isClosePrepared(await get(rpc), "2026-12"), true);
    await finalize(rpc);
  } finally {
    await db.close();
  }
});
test("dışlama aktarımda korunur; geri alma açık dönemde yeniden hesaplatır", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    let state = await get(rpc);
    await rpc.rpc("efor_task_exclusions", {
      actor: ADMIN,
      expected_revision: state.revision,
      target_month: "2026-12",
      task_keys: [key],
      exclusion_reason: "Operasyonel kontrol kaydı",
      exclusion_enabled: true,
    });
    state = await prepare(rpc);
    assert.equal(
      computeReview(state, "2026-12").people[0]!.tasks.hoursUnits,
      "0",
    );
    assert.equal(
      computeReview(state, "2026-12").people[0]!.invoice.totalNetCents,
      "0",
    );
    await rpc.rpc("efor_task_exclusions", {
      actor: ADMIN,
      expected_revision: state.revision,
      target_month: "2026-12",
      task_keys: [key],
      exclusion_reason: "Karar geri alındı",
      exclusion_enabled: false,
    });
    assert.equal(
      computeReview(await get(rpc), "2026-12").people[0]!.tasks.hoursUnits,
      "300",
    );
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from efor_private.audit_events where event='task_exclusion_changed'",
        )
      ).rows[0]!.n,
      2,
    );
  } finally {
    await db.close();
  }
});
test("kesinleşmiş dışlama sonraki aya ücret taşımaz; geçmiş döküm değişmez", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    let s = await get(rpc);
    await rpc.rpc("efor_task_exclusions", {
      actor: ADMIN,
      expected_revision: s.revision,
      target_month: "2026-12",
      task_keys: [key],
      exclusion_reason: "Tekrar kayıt",
      exclusion_enabled: true,
    });
    await finalize(rpc);
    const before = await rpc.rpc("efor_final", {
      actor: ADMIN,
      target_month: "2026-12",
    });
    s = await get(rpc);
    await rpc.rpc("efor_task_exclusions", {
      actor: ADMIN,
      expected_revision: s.revision,
      target_month: "2027-01",
      task_keys: [key],
      exclusion_reason: "Karar geri alındı",
      exclusion_enabled: false,
    });
    s = await get(rpc);
    assert.ok(s.settledExcludedTaskKeys!.includes(key));
    assert.equal(computeReview(s, "2027-01").people[0]!.tasks.hoursUnits, "0");
    assert.deepEqual(
      await rpc.rpc("efor_final", { actor: ADMIN, target_month: "2026-12" }),
      before,
    );
  } finally {
    await db.close();
  }
});
test("toplu dışlamanın bir görevi geçersizse hiçbir karar veya audit kalmaz", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db),
      s = await get(rpc);
    await assert.rejects(
      () =>
        rpc.rpc("efor_task_exclusions", {
          actor: ADMIN,
          expected_revision: s.revision,
          target_month: "2026-12",
          task_keys: [key, '["other","missing"]'],
          exclusion_reason: "Tekrar",
          exclusion_enabled: true,
        }),
      /invalid_task_selection/,
    );
    assert.deepEqual(await get(rpc), s);
  } finally {
    await db.close();
  }
});
test("belirsiz boylandırma aktarımı/kapanışı kilitler; doğrulama sonrası yeni aktarım gerekir", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db),
      s = await get(rpc),
      request = crypto.randomUUID();
    const args = {
      actor: ADMIN,
      expected_revision: s.revision,
      target_month: "2026-12",
      request_key: request,
      task_key: key,
      target_size: "S",
      expected_labels: [],
      target_labels: ["label-s"],
    };
    const first = await rpc.rpc<{ created: boolean }>("efor_size_begin", args);
    assert.equal(first.created, true);
    assert.equal(isClosePrepared(await get(rpc), "2026-12"), false);
    assert.equal(
      (await rpc.rpc<{ created: boolean }>("efor_size_begin", args)).created,
      false,
    );
    await assert.rejects(
      () => rpc.rpc("efor_size_begin", { ...args, target_size: "M" }),
      /idempotency_conflict/,
    );
    await assert.rejects(
      () => rpc.rpc("efor_begin_import", { request_key: crypto.randomUUID() }),
      /sizing_pending/,
    );
    await rpc.rpc("efor_size_finish", {
      actor: ADMIN,
      request_key: request,
      result_status: "uncertain",
    });
    await assert.rejects(() => prepare(rpc), /sizing_pending/);
    await rpc.rpc("efor_size_finish", {
      actor: ADMIN,
      request_key: request,
      result_status: "verified",
    });
    await assert.rejects(() => finalize(rpc), /close_not_prepared/);
    await prepare(rpc);
    await finalize(rpc);
  } finally {
    await db.close();
  }
});
test("yeni kayıtların RLS ve yönetici sınırları korunur", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db),
      s = await get(rpc);
    await assert.rejects(
      () =>
        rpc.rpc("efor_task_exclusions", {
          actor: EMPLOYEE,
          expected_revision: s.revision,
          target_month: "2026-12",
          task_keys: [key],
          exclusion_reason: "No",
          exclusion_enabled: true,
        }),
      /forbidden/,
    );
    for (const role of ["anon", "authenticated", "service_role"]) {
      await db.exec(`set role ${role}`);
      for (const table of [
        "task_exclusions",
        "close_preparations",
        "sizing_operations",
      ])
        await assert.rejects(
          () => db.query(`select * from efor_private.${table}`),
          /permission denied/,
        );
      await db.exec("reset role");
    }
  } finally {
    await db.close();
  }
});
