import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Client, Pool } from "pg";
import { migrate, seed, repository } from "../database/support.ts";
import { createSupabaseClients } from "../../src/server/repository.ts";
import { createApi } from "../../src/server/api.ts";
import { computeReview } from "../../src/server/calculation.ts";
import type { StoredState } from "../../src/server/state.ts";
import type { AuthSession } from "../../src/server/repository.ts";

type Settings = {
  API_URL: string;
  DB_URL: string;
  ANON_KEY: string;
  SERVICE_ROLE_KEY: string;
};
let settings: Settings;
const identities: {
  id: string;
  email: string;
  password: string;
  session: AuthSession;
}[] = [];
const databases = new Set<string>();
const createdUserIds = new Set<string>();
let root: Client;
const secret = "local-integration-only-".repeat(3);

before(async () => {
  try {
    settings = JSON.parse(
      await readFile(
        new URL("../../.local/supabase-status.json", import.meta.url),
        "utf8",
      ),
    );
  } catch {
    throw new Error(
      "Yerel ortam hazır değil: scripts/local-start.sh adımını uygulayın.",
    );
  }
  const api = new URL(settings.API_URL),
    database = new URL(settings.DB_URL);
  if (
    !["localhost", "127.0.0.1"].includes(api.hostname) ||
    api.port !== "58321" ||
    !["localhost", "127.0.0.1"].includes(database.hostname) ||
    database.port !== "58322"
  )
    throw new Error("Yalnız bu projenin yerel test portları kullanılabilir.");
  root = new Client({ connectionString: settings.DB_URL });
  await root.connect();
  const diagnosticFetch: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    if (new URL(String(input)).pathname === "/auth/v1/token" && !response.ok) {
      const data = (await response
        .clone()
        .json()
        .catch(() => ({}))) as { error_code?: unknown; code?: unknown };
      const raw = String(data.error_code ?? data.code ?? "unknown");
      const code = /^[a-z0-9_]{1,64}$/.test(raw) ? raw : "unknown";
      throw new Error(
        `Yerel Auth hazırlık hatası: HTTP ${response.status}, code=${code}`,
      );
    }
    return response;
  };
  const auth = createSupabaseClients(
    settings.API_URL,
    settings.ANON_KEY,
    settings.SERVICE_ROLE_KEY,
    diagnosticFetch,
  ).auth;
  for (let i = 0; i < 3; i++) {
    const email = `efor-test-${crypto.randomUUID()}@example.test`,
      password = crypto.randomUUID() + "Aa1!";
    const response = await fetch(`${settings.API_URL}/auth/v1/admin/users`, {
      method: "POST",
      headers: {
        apikey: settings.SERVICE_ROLE_KEY,
        Authorization: `Bearer ${settings.SERVICE_ROLE_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        email,
        password,
        email_confirm: true,
        user_metadata: { role: "admin" },
      }),
    });
    if (!response.ok)
      throw new Error(
        `Yerel Auth test kullanıcısı oluşturulamadı: ${response.status}`,
      );
    const user = (await response.json()) as { id: string };
    createdUserIds.add(user.id);
    identities.push({
      id: user.id,
      email,
      password,
      session: await auth.signIn(email, password),
    });
  }
});
after(async () => {
  if (root) {
    for (const db of databases)
      await root.query(`drop database if exists ${db} with (force)`);
    await root.end();
  }
  if (settings) {
    for (const id of createdUserIds)
      await fetch(`${settings.API_URL}/auth/v1/admin/users/${id}`, {
        method: "DELETE",
        headers: {
          apikey: settings.SERVICE_ROLE_KEY,
          Authorization: `Bearer ${settings.SERVICE_ROLE_KEY}`,
        },
      });
  }
});

async function environment() {
  const name = "efor_test_" + crypto.randomUUID().replaceAll("-", "");
  await root.query(`create database ${name} template template0`);
  databases.add(name);
  const url = new URL(settings.DB_URL);
  url.pathname = "/" + name;
  const owner = new Client({ connectionString: url.toString() });
  await owner.connect();
  await owner.query(
    "create schema auth; create table auth.users(id uuid primary key);",
  );
  await migrate({
    query: async (sql, params) => owner.query(sql, params),
    exec: (sql) => owner.query(sql),
  });
  const admin = identities[0]!,
    employee = identities[1]!;
  await seed(
    {
      query: async (sql, params) => owner.query(sql, params),
      exec: (sql) => owner.query(sql),
    },
    admin.id,
    employee.id,
  );
  const pool = new Pool({ connectionString: url.toString(), max: 6 });
  const sqlRepository = repository({
    async query<T extends Record<string, unknown>>(
      sql: string,
      params?: unknown[],
    ) {
      const connection = await pool.connect();
      try {
        await connection.query("set role service_role");
        return await connection.query<T>(sql, params);
      } finally {
        await connection.query("reset role");
        connection.release();
      }
    },
    exec: (sql) => owner.query(sql),
  });
  const auth = createSupabaseClients(
    settings.API_URL,
    settings.ANON_KEY,
    settings.SERVICE_ROLE_KEY,
  ).auth;
  const api = createApi({
    repository: sqlRepository,
    auth,
    aliases: new Map([
      ["cronbi-yonetici", { email: admin.email, role: "admin" }],
      ["cronbi-ekip", { email: employee.email, role: "employee" }],
    ]),
    ingestSecret: secret,
    loginSalt: secret,
    allowedOrigin: "http://127.0.0.1:58300",
  });
  return {
    owner,
    rpc: sqlRepository,
    api,
    admin,
    employee,
    async close() {
      await owner.query("rollback");
      await pool.end();
      await owner.end();
      await root.query(`drop database ${name} with (force)`);
      databases.delete(name);
    },
  };
}
function request(
  route: string,
  body: unknown,
  token = identities[0]!.session.access_token,
) {
  return new Request(`http://127.0.0.1/${route}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}
async function prepareReview(env: Awaited<ReturnType<typeof environment>>) {
  const state = await env.rpc.rpc<StoredState>("efor_state", {
    actor: env.admin.id,
  });
  const result = await env.rpc.rpc<{ reviewId: string }>("efor_save_review", {
    actor: env.admin.id,
    expected_revision: state.revision,
    target_month: "2026-12",
    computed_payload: computeReview(state, "2026-12"),
  });
  return {
    actor: env.admin.id,
    review_id: result.reviewId,
    expected_revision: state.revision,
    request_key: crypto.randomUUID(),
    meeting_confirmed: true,
  };
}

test("yerel Auth, çalışan/yönetici ayrımı ve metadata ile yetki yükseltememe", async () => {
  const env = await environment();
  try {
    assert.equal(
      (
        await env.api(
          request("admin-state", {}, env.employee.session.access_token),
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await env.api(
          request("admin-state", {}, identities[2]!.session.access_token),
        )
      ).status,
      403,
    );
    assert.equal((await env.api(request("admin-state", {}))).status, 200);
    const login = await env.api(
      request("login", {
        username: "cronbi-ekip",
        password: env.employee.password,
      }),
    );
    assert.equal(login.status, 200);
    assert.equal((await login.json()).role, "employee");
    await env.owner.query(
      "update efor_private.app_accounts set enabled=false where user_id=$1",
      [env.admin.id],
    );
    assert.equal((await env.api(request("admin-state", {}))).status, 403);
  } finally {
    await env.close();
  }
});

test("gerçek PostgREST service RPC izinleri; çalışan tokenı aynı RPCyi çağıramaz", async () => {
  const admin = identities[0]!;
  await root.query(
    "insert into efor_private.app_accounts(user_id,app_role) values($1,'admin')",
    [admin.id],
  );
  try {
    const clients = createSupabaseClients(
      settings.API_URL,
      settings.ANON_KEY,
      settings.SERVICE_ROLE_KEY,
    );
    assert.deepEqual(
      await clients.repository.rpc("efor_account", { actor: admin.id }),
      { role: "admin" },
    );
    const forbidden = await fetch(
      `${settings.API_URL}/rest/v1/rpc/efor_account`,
      {
        method: "POST",
        headers: {
          apikey: settings.ANON_KEY,
          Authorization: `Bearer ${admin.session.access_token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ actor: admin.id }),
      },
    );
    assert.equal(forbidden.status, 403);
  } finally {
    await root.query("delete from efor_private.app_accounts where user_id=$1", [
      admin.id,
    ]);
  }
});

test("iki eşzamanlı aynı istek bir kesin döküm ve bir görev ödemesi üretir", async () => {
  const env = await environment();
  try {
    const args = await prepareReview(env);
    const responses = await Promise.all([
      env.rpc.rpc<{ replayed: boolean }>("efor_finalize", args),
      env.rpc.rpc<{ replayed: boolean }>("efor_finalize", args),
    ]);
    assert.deepEqual(responses.map((x) => x.replayed).sort(), [false, true]);
    assert.equal(
      (
        await env.owner.query(
          "select count(*)::int as n from efor_private.final_snapshots where month='2026-12'",
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await env.owner.query(
          "select count(*)::int as n from efor_private.paid_tasks where month='2026-12'",
        )
      ).rows[0].n,
      1,
    );
  } finally {
    await env.close();
  }
});

test("gerçek oturum başlangıcı ve title/toplu atama komutları API üzerinden tamamlanır", async () => {
  const env = await environment();
  try {
    const employeeSession = await env.api(
      request("session", {}, env.employee.session.access_token),
    );
    assert.equal(employeeSession.status, 200);
    const bootstrap = await employeeSession.json();
    assert.equal(bootstrap.role, "employee");
    assert.ok(bootstrap.periods.length);
    assert.ok(bootstrap.sourceSyncedAt);
    assert.deepEqual(
      Object.keys(bootstrap).sort(),
      [
        "role",
        "revision",
        "currentMonth",
        "periods",
        "sourceStatus",
        "sourceSyncedAt",
      ].sort(),
    );
    const command = {
      type: "save_title_with_fees",
      name: "Integration Level",
      effectiveMonth: "2026-12",
      values: {
        hourlyRate: "310",
        fixedFee: "81000",
        fixedFeeMode: "net",
        vatPercent: "20",
      },
    };
    const previewResponse = await env.api(
      request("preview-command", { revision: bootstrap.revision, command }),
    );
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json();
    assert.equal(preview.configurationAfter.titles.length, 1);
    const beforeSave = await env.rpc.rpc<StoredState>("efor_state", {
      actor: env.admin.id,
    });
    assert.equal(beforeSave.titles.length, 0);
    const save = await env.api(
      request("command", { revision: bootstrap.revision, command }),
    );
    assert.equal(save.status, 200);
    const saved = await save.json();
    const assignment = {
      type: "assign_titles",
      memberIds: ["person-b", "person-a"],
      titleId: saved.id,
      effectiveMonth: "2026-12",
    };
    const assigned = await env.api(
      request("command", { revision: saved.revision, command: assignment }),
    );
    assert.equal(assigned.status, 200);
    const after = await env.rpc.rpc<StoredState>("efor_state", {
      actor: env.admin.id,
    });
    assert.equal(after.assignments.length, 2);
    assert.equal(BigInt(after.revision), BigInt(bootstrap.revision) + 2n);
    const stale = await env.api(
      request("command", { revision: saved.revision, command: assignment }),
    );
    assert.equal(stale.status, 409);
    const denied = await env.api(
      request(
        "command",
        { revision: after.revision, command: assignment },
        env.employee.session.access_token,
      ),
    );
    assert.equal(denied.status, 403);
    const board = await env.api(
      request("board", { month: "2026-12" }, env.employee.session.access_token),
    );
    assert.equal(board.status, 200);
    const response = await board.json();
    assert.equal(response.people[0].invoice.hourlyRateCents, "31000");
    assert.equal(response.people[0].tasks.counted[0].size, "S");
    assert.ok(response.sourceSyncedAt);
    await env.owner.query(
      "create or replace function efor_private.current_month() returns text language sql stable set search_path='' as $$select '2026-12'::text$$;",
    );
    const ongoing = await (
      await env.api(
        request(
          "board",
          { month: "2026-12" },
          env.employee.session.access_token,
        ),
      )
    ).json();
    assert.equal(ongoing.phase, "ongoing");
    assert.equal(
      ongoing.people[0].invoice.contractedFixedGrossCents,
      "9720000",
    );
    assert.equal(ongoing.people[0].invoice.excessDraftGrossCents, "0");
    assert.equal(
      Object.hasOwn(ongoing.people[0].invoice, "totalGrossCents"),
      false,
    );
    await env.owner.query(
      "create or replace function efor_private.current_month() returns text language sql stable set search_path='' as $$select '2027-02'::text$$;",
    );
    const failedRun = await env.rpc.rpc<{ id: string }>("efor_begin_import", {
      request_key: crypto.randomUUID(),
    });
    await env.rpc.rpc("efor_finish_import", {
      run_id: failedRun.id,
      source_payload: null,
      error_code: "source_fetch_failed",
    });
    const failedSession = await (
      await env.api(request("session", {}, env.employee.session.access_token))
    ).json();
    assert.equal(failedSession.sourceStatus, "failed");
    assert.equal(failedSession.sourceSyncedAt, bootstrap.sourceSyncedAt);
  } finally {
    await env.close();
  }
});

test("gerçek PostgreSQL boş aktarım tekrarını ve kadro dışı düzeltmeyle kapanışı reddeder", async () => {
  const env = await environment();
  try {
    const s = await env.rpc.rpc<StoredState>("efor_state", {
      actor: env.admin.id,
    });
    await assert.rejects(
      () =>
        env.rpc.rpc("efor_finish_import", {
          run_id: s.sourceRunId,
          source_payload: null,
          error_code: null,
        }),
      (error) =>
        error instanceof Error && error.message === "idempotency_conflict",
    );
    await env.owner.query(
      "insert into efor_private.adjustments(member_id,source_month,target_month,amount_net,direction,reason,agreed) values('person-b','2026-11','2026-12','100','credit','Historical correction',true); update efor_private.staff set excluded=true where member_id='person-b';",
    );
    const reviewResponse = await env.api(
      request("review", { month: "2026-12", revision: s.revision }),
    );
    assert.equal(reviewResponse.status, 200);
    const review = await reviewResponse.json();
    assert.ok(
      review.payload.blockers.some((code: string) =>
        code.endsWith(":adjustment_member_not_active"),
      ),
    );
    const closing = await env.api(
      request("finalize", {
        reviewId: review.reviewId,
        revision: s.revision,
        requestKey: crypto.randomUUID(),
        meetingConfirmed: true,
      }),
    );
    assert.equal(closing.status, 409);
    assert.deepEqual(await closing.json(), { error: "calculation_blocked" });
    const after = await env.rpc.rpc<StoredState>("efor_state", {
      actor: env.admin.id,
    });
    assert.equal(
      after.periods.find((p) => p.month === "2026-12")!.status,
      "open",
    );
    assert.deepEqual(after.paidTaskKeys, []);
  } finally {
    await env.close();
  }
});

test("iki yönetici sekmesinden farklı kapanış isteğinde yalnız biri geçer", async () => {
  const env = await environment();
  try {
    const args = await prepareReview(env);
    const results = await Promise.allSettled([
      env.rpc.rpc("efor_finalize", args),
      env.rpc.rpc("efor_finalize", {
        ...args,
        request_key: crypto.randomUUID(),
      }),
    ]);
    assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(results.filter((x) => x.status === "rejected").length, 1);
  } finally {
    await env.close();
  }
});

test("aktarım ve kesinleştirme yarışında eski sürüm veya kaynak durumu kapanışı reddeder", async () => {
  const env = await environment();
  try {
    const args = await prepareReview(env);
    await env.owner.query("begin");
    await env.owner.query(
      "select * from efor_private.runtime_state where singleton for update",
    );
    const importing = env.rpc.rpc("efor_begin_import", {
      request_key: crypto.randomUUID(),
    });
    // Bloklanan aktarım bağlantısının gerçekten kilide girdiğini gözle.
    let waiting = false;
    for (let i = 0; i < 50; i++) {
      const rows = await root.query(
        "select 1 from pg_stat_activity where datname=$1 and wait_event_type='Lock' and query like '%efor_begin_import%'",
        [env.owner.database],
      );
      if (rows.rowCount) {
        waiting = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(waiting, true);
    const closing = env.rpc.rpc("efor_finalize", args).then(
      () => ({ ok: true }),
      () => ({ ok: false }),
    );
    await env.owner.query("commit");
    await importing;
    assert.equal((await closing).ok, false);
    assert.equal(
      (
        await env.owner.query(
          "select status from efor_private.periods where month='2026-12'",
        )
      ).rows[0].status,
      "open",
    );
  } finally {
    await env.close();
  }
});

test("e-posta girişi açıkken herkese açık yeni kayıt kapalı kalır", async () => {
  const response = await fetch(`${settings.API_URL}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: settings.ANON_KEY, "content-type": "application/json" },
    body: JSON.stringify({
      email: `unregistered-${crypto.randomUUID()}@example.test`,
      password: crypto.randomUUID() + "Aa1!",
    }),
  });
  const body = (await response.json()) as {
    error_code?: string;
    code?: string;
  };
  assert.ok([400, 422].includes(response.status));
  assert.equal(body.error_code ?? body.code, "signup_disabled");
});
