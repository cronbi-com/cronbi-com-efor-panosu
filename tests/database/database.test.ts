import { test } from "node:test";
import assert from "node:assert/strict";
import {
  memoryDatabase,
  seed,
  repository,
  ADMIN,
  EMPLOYEE,
} from "./support.ts";
import { computeReview } from "../../src/server/calculation.ts";
import type { StoredState } from "../../src/server/state.ts";

async function sqlFailure(action: () => Promise<unknown>, message: string) {
  await assert.rejects(
    action,
    (error) => error instanceof Error && error.message.includes(message),
  );
}

test("başarılı aktarımın boş veya farklı gövdeli tekrarı başarı sayılmaz", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    const s = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    for (const payload of [null, {}])
      await sqlFailure(
        () =>
          rpc.rpc("efor_finish_import", {
            run_id: s.sourceRunId,
            source_payload: payload,
            error_code: null,
          }),
        "idempotency_conflict",
      );
    const replay = await rpc.rpc<{ status: string }>("efor_finish_import", {
      run_id: s.sourceRunId,
      source_payload: s.source,
      error_code: null,
    });
    assert.equal(replay.status, "success");
    const after = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.equal(after.revision, s.revision);
    assert.deepEqual(after.source, s.source);
  } finally {
    await db.close();
  }
});

test("kadro dışı düzeltme kesinleştirmeyi engeller; hiçbir ödeme kaydı yazılmaz", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    await db.exec(
      "insert into efor_private.adjustments(member_id,source_month,target_month,amount_net,direction,reason,agreed) values('person-b','2026-11','2026-12','100','credit','Historical correction',true); update efor_private.staff set excluded=true where member_id='person-b';",
    );
    const s = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const payload = computeReview(s, "2026-12");
    assert.ok(
      payload.blockers.some((code) =>
        code.endsWith(":adjustment_member_not_active"),
      ),
    );
    const review = await rpc.rpc<{ reviewId: string }>("efor_save_review", {
      actor: ADMIN,
      expected_revision: s.revision,
      target_month: "2026-12",
      computed_payload: payload,
    });
    await sqlFailure(
      () =>
        rpc.rpc("efor_finalize", {
          actor: ADMIN,
          expected_revision: s.revision,
          review_id: review.reviewId,
          request_key: "33333333-3333-4333-8333-333333333333",
          meeting_confirmed: true,
        }),
      "calculation_blocked",
    );
    const after = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.equal(
      after.periods.find((p) => p.month === "2026-12")!.status,
      "open",
    );
    assert.deepEqual(after.paidTaskKeys, []);
    assert.equal(after.revision, s.revision);
  } finally {
    await db.close();
  }
});

test("SQL migration, RLS ve RPC izinleri gerçek Postgres motorunda", async () => {
  const db = await memoryDatabase();
  try {
    const tables = await db.query<{ tablename: string; rowsecurity: boolean }>(
      "select tablename,rowsecurity from pg_tables where schemaname='efor_private'",
    );
    assert.equal(tables.rows.length, 14);
    assert.ok(tables.rows.every((row) => row.rowsecurity));
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await sqlFailure(
        () => db.query("select public.efor_account($1)", [ADMIN]),
        "permission denied",
      );
      await sqlFailure(
        () => db.query("select * from efor_private.runtime_state"),
        "permission denied",
      );
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    await sqlFailure(
      () => db.query("select * from efor_private.runtime_state"),
      "permission denied",
    );
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});

test("SQL kayıtlar rol, sürüm ve kapalı ay denetimiyle saklanır", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    let state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    await sqlFailure(
      () =>
        rpc.rpc("efor_admin_command", {
          actor: EMPLOYEE,
          expected_revision: state.revision,
          command: { type: "open_period", month: "2027-02" },
        }),
      "forbidden",
    );
    await sqlFailure(
      () =>
        rpc.rpc("efor_admin_command", {
          actor: ADMIN,
          expected_revision: "0",
          command: { type: "open_period", month: "2027-02" },
        }),
      "stale_revision",
    );
    const title = await rpc.rpc<{ id: string }>("efor_admin_command", {
      actor: ADMIN,
      expected_revision: state.revision,
      command: { type: "save_title", name: "Synthetic title" },
    });
    state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.equal(state.titles[0]!.id, title.id);
    await rpc.rpc("efor_admin_command", {
      actor: ADMIN,
      expected_revision: state.revision,
      command: {
        type: "save_parameter",
        scope: "personal",
        scopeRef: "person-a",
        effectiveMonth: "2026-12",
        values: { hourlyRate: "0" },
      },
    });
    state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.equal(
      computeReview(state, "2026-12").people[0]!.invoice.hourlyRateCents,
      "0",
    );
    await db.query(
      "update efor_private.app_accounts set enabled=false where user_id=$1",
      [ADMIN],
    );
    await sqlFailure(
      () => rpc.rpc("efor_state", { actor: ADMIN }),
      "forbidden",
    );
  } finally {
    await db.close();
  }
});

test("SQL önizleme, kesinleştirme, idempotency ve kapalı kayıt korumaları", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    let state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const first = computeReview(state, "2026-12");
    assert.equal(first.blockers.length, 0);
    let review = await rpc.rpc<{ reviewId: string }>("efor_save_review", {
      actor: ADMIN,
      expected_revision: state.revision,
      target_month: "2026-12",
      computed_payload: first,
    });
    const staleRevision = state.revision;
    await rpc.rpc("efor_admin_command", {
      actor: ADMIN,
      expected_revision: state.revision,
      command: { type: "save_title", name: "Change" },
    });
    await sqlFailure(
      () =>
        rpc.rpc("efor_finalize", {
          actor: ADMIN,
          review_id: review.reviewId,
          expected_revision: staleRevision,
          request_key: crypto.randomUUID(),
          meeting_confirmed: true,
        }),
      "stale_revision",
    );
    state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    review = await rpc.rpc("efor_save_review", {
      actor: ADMIN,
      expected_revision: state.revision,
      target_month: "2026-12",
      computed_payload: computeReview(state, "2026-12"),
    });
    const request = crypto.randomUUID();
    const args = {
      actor: ADMIN,
      review_id: review.reviewId,
      expected_revision: state.revision,
      request_key: request,
      meeting_confirmed: true,
    };
    await sqlFailure(
      () => rpc.rpc("efor_finalize", { ...args, meeting_confirmed: false }),
      "meeting_not_confirmed",
    );
    const final = await rpc.rpc<{ payload: unknown; replayed: boolean }>(
      "efor_finalize",
      args,
    );
    assert.equal(final.replayed, false);
    assert.equal(
      (await rpc.rpc<{ replayed: boolean }>("efor_finalize", args)).replayed,
      true,
    );
    await sqlFailure(
      () =>
        db.query(
          "update efor_private.final_snapshots set payload='{}' where month='2026-12'",
        ),
      "immutable_record",
    );
    await sqlFailure(
      () =>
        db.query(
          "delete from efor_private.final_snapshots where month='2026-12'",
        ),
      "immutable_record",
    );
    await sqlFailure(
      () =>
        db.query(
          "update efor_private.periods set status='open' where month='2026-12'",
        ),
      "closed_period",
    );
    await sqlFailure(
      () =>
        db.query("delete from efor_private.paid_tasks where month='2026-12'"),
      "immutable_record",
    );
    state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.equal(state.paidTaskKeys.length, 1);
    assert.equal(
      computeReview(state, "2027-01").people[0]!.invoice.totalGrossCents,
      "0",
    );
    const snapshot = await rpc.rpc("efor_final", {
      actor: EMPLOYEE,
      target_month: "2026-12",
    });
    assert.deepEqual(snapshot, final.payload);
    await sqlFailure(
      () =>
        rpc.rpc("efor_admin_command", {
          actor: ADMIN,
          expected_revision: state.revision,
          command: {
            type: "save_parameter",
            scope: "default",
            effectiveMonth: "2026-12",
            values: {},
          },
        }),
      "closed_effective_period",
    );
  } finally {
    await db.close();
  }
});

test("SQL kapanışın ortasındaki hata bütün yazmaları geri alır", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    const state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const payload = computeReview(state, "2026-12");
    const review = await rpc.rpc<{ reviewId: string }>("efor_save_review", {
      actor: ADMIN,
      expected_revision: state.revision,
      target_month: "2026-12",
      computed_payload: payload,
    });
    await db.query(
      "insert into efor_private.paid_tasks(task_key,month) values($1,'2026-11')",
      [payload.countedTaskKeys[0]],
    );
    await assert.rejects(() =>
      rpc.rpc("efor_finalize", {
        actor: ADMIN,
        review_id: review.reviewId,
        expected_revision: state.revision,
        request_key: crypto.randomUUID(),
        meeting_confirmed: true,
      }),
    );
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int as n from efor_private.final_snapshots where month='2026-12'",
        )
      ).rows[0]!.n,
      0,
    );
    assert.equal(
      (
        await db.query<{ status: string }>(
          "select status from efor_private.periods where month='2026-12'",
        )
      ).rows[0]!.status,
      "open",
    );
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int as n from efor_private.audit_events where event='period_finalized'",
        )
      ).rows[0]!.n,
      0,
    );
  } finally {
    await db.close();
  }
});

test("SQL başarısız aktarım önceki kaynağı korur; kapanışa engeldir", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    const old = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const run = await rpc.rpc<{ id: string }>("efor_begin_import", {
      request_key: crypto.randomUUID(),
    });
    await sqlFailure(
      () => rpc.rpc("efor_begin_import", { request_key: crypto.randomUUID() }),
      "import_running",
    );
    await rpc.rpc("efor_finish_import", {
      run_id: run.id,
      source_payload: null,
      error_code: "source_fetch_failed",
    });
    const state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.deepEqual(state.source, old.source);
    assert.equal(state.sourceStatus, "failed");
    const payload = computeReview(state, "2026-12");
    assert.ok(payload.blockers.includes("source_not_ready"));
    const review = await rpc.rpc<{ reviewId: string }>("efor_save_review", {
      actor: ADMIN,
      expected_revision: state.revision,
      target_month: "2026-12",
      computed_payload: payload,
    });
    await sqlFailure(
      () =>
        rpc.rpc("efor_finalize", {
          actor: ADMIN,
          review_id: review.reviewId,
          expected_revision: state.revision,
          request_key: crypto.randomUUID(),
          meeting_confirmed: true,
        }),
      "source_not_ready",
    );
  } finally {
    await db.close();
  }
});

test("SQL ay sırası, takvim ve global giriş sınırı denetlenir", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    const state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const payload = computeReview(state, "2027-01");
    const review = await rpc.rpc<{ reviewId: string }>("efor_save_review", {
      actor: ADMIN,
      expected_revision: state.revision,
      target_month: "2027-01",
      computed_payload: payload,
    });
    await sqlFailure(
      () =>
        rpc.rpc("efor_finalize", {
          actor: ADMIN,
          review_id: review.reviewId,
          expected_revision: state.revision,
          request_key: crypto.randomUUID(),
          meeting_confirmed: true,
        }),
      "older_open_period",
    );
    await db.exec(
      "create or replace function efor_private.current_month() returns text language sql stable set search_path='' as $$select '2026-12'::text$$",
    );
    const r = await rpc.rpc<{ reviewId: string }>("efor_save_review", {
      actor: ADMIN,
      expected_revision: state.revision,
      target_month: "2026-12",
      computed_payload: computeReview(
        { ...state, currentMonth: "2026-12" },
        "2026-12",
      ),
    });
    await sqlFailure(
      () =>
        rpc.rpc("efor_finalize", {
          actor: ADMIN,
          review_id: r.reviewId,
          expected_revision: state.revision,
          request_key: crypto.randomUUID(),
          meeting_confirmed: true,
        }),
      "month_not_ended",
    );
    for (let i = 0; i < 10; i++)
      assert.equal(
        await rpc.rpc("efor_login_limit", { bucket_key: "a".repeat(64) }),
        true,
      );
    assert.equal(
      await rpc.rpc("efor_login_limit", { bucket_key: "a".repeat(64) }),
      false,
    );
  } finally {
    await db.close();
  }
});

test("SQL ayar önizlemesi kayıt ve sürüm değiştirmez; kısıtları atlamaz", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    const before = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const preview = await rpc.rpc<{ after: StoredState }>(
      "efor_preview_command",
      {
        actor: ADMIN,
        expected_revision: before.revision,
        command: {
          type: "save_parameter",
          scope: "personal",
          scopeRef: "person-a",
          effectiveMonth: "2026-12",
          values: { hourlyRate: "0" },
        },
      },
    );
    assert.equal(
      computeReview(preview.after, "2026-12").people[0]!.invoice
        .hourlyRateCents,
      "0",
    );
    const after = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    assert.equal(after.revision, before.revision);
    assert.deepEqual(after.parameters, before.parameters);
    await sqlFailure(
      () =>
        rpc.rpc("efor_preview_command", {
          actor: EMPLOYEE,
          expected_revision: before.revision,
          command: { type: "save_title", name: "No" },
        }),
      "forbidden",
    );
  } finally {
    await db.close();
  }
});

test("SQL parasal düzeltme kapandıktan sonra değiştirilemez", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    let state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const correction = await rpc.rpc<{ id: string }>("efor_admin_command", {
      actor: ADMIN,
      expected_revision: state.revision,
      command: {
        type: "save_adjustment",
        memberId: "person-a",
        sourceMonth: "2026-11",
        targetMonth: "2026-12",
        amountNet: "100",
        direction: "credit",
        reason: "Synthetic agreement",
        agreed: true,
      },
    });
    state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    const payload = computeReview(state, "2026-12");
    assert.equal(payload.people[0]!.invoice.adjustmentNetCents, "10000");
    const review = await rpc.rpc<{ reviewId: string }>("efor_save_review", {
      actor: ADMIN,
      expected_revision: state.revision,
      target_month: "2026-12",
      computed_payload: payload,
    });
    await rpc.rpc("efor_finalize", {
      actor: ADMIN,
      review_id: review.reviewId,
      expected_revision: state.revision,
      request_key: crypto.randomUUID(),
      meeting_confirmed: true,
    });
    await sqlFailure(
      () =>
        db.query("delete from efor_private.adjustments where id=$1", [
          correction.id,
        ]),
      "closed_period",
    );
    await sqlFailure(
      () =>
        db.query(
          "update efor_private.adjustments set target_month=$1 where id=$2",
          ["2027-01", correction.id],
        ),
      "closed_period",
    );
  } finally {
    await db.close();
  }
});

test("kesilmiş aktarımın süresi dolunca yeni job güvenle devralır", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    const old = await rpc.rpc<{ id: string }>("efor_begin_import", {
      request_key: crypto.randomUUID(),
    });
    await db.query(
      "update efor_private.source_runs set started_at=now()-interval '1 hour' where id=$1",
      [old.id],
    );
    const next = await rpc.rpc<{ id: string }>("efor_begin_import", {
      request_key: crypto.randomUUID(),
    });
    assert.notEqual(next.id, old.id);
    await sqlFailure(
      () =>
        rpc.rpc("efor_finish_import", {
          run_id: old.id,
          source_payload: null,
          error_code: "interrupted",
        }),
      "invalid_import_run",
    );
  } finally {
    await db.close();
  }
});

test("dönem açmada atlanan ay sonraki kapanışta kaybolmaz", async () => {
  const db = await memoryDatabase();
  try {
    const rpc = await seed(db);
    const state = await rpc.rpc<StoredState>("efor_state", { actor: ADMIN });
    await sqlFailure(
      () =>
        rpc.rpc("efor_admin_command", {
          actor: ADMIN,
          expected_revision: state.revision,
          command: { type: "open_period", month: "2027-03" },
        }),
      "missing_previous_period",
    );
    await rpc.rpc("efor_admin_command", {
      actor: ADMIN,
      expected_revision: state.revision,
      command: { type: "open_period", month: "2027-02" },
    });
  } finally {
    await db.close();
  }
});
