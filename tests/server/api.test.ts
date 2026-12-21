import { state } from "../fixtures/server-state.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createApi } from "../../src/server/api.ts";
import {
  createSupabaseClients,
  ServiceError,
} from "../../src/server/repository.ts";
import type { Repository, AuthGateway } from "../../src/server/repository.ts";
import { validateCommand } from "../../src/server/commands.ts";

function fixture(role = "admin") {
  const calls: { name: string; parameters: Record<string, unknown> }[] = [];
  const db: Repository = {
    async rpc<T>(name: string, parameters: Record<string, unknown>) {
      calls.push({ name, parameters });
      if (name === "efor_account") return { role } as T;
      if (name === "efor_login_limit") return true as T;
      if (name === "efor_state") return state() as T;
      return { ok: true } as T;
    },
  };
  const auth: AuthGateway = {
    async verify(token) {
      if (token !== "valid") throw new ServiceError("unauthorized", 401);
      return "actor-from-auth";
    },
    async signIn(email, password) {
      if (
        password !== "synthetic-password" ||
        email === "unknown-user@invalid.example"
      )
        throw new ServiceError("invalid_credentials", 401);
      return {
        access_token: "valid",
        refresh_token: "refresh",
        expires_in: 3600,
        token_type: "bearer",
      };
    },
  };
  const options = {
    repository: db,
    auth,
    aliases: new Map([
      [
        "cronbi-ekip",
        { email: "employee@example.test", role: "employee" as const },
      ],
      [
        "cronbi-yonetici",
        { email: "admin@example.test", role: "admin" as const },
      ],
    ]),
    loginSalt: "s".repeat(40),
    ingestSecret: "i".repeat(40),
    allowedOrigin: "http://127.0.0.1:58300",
  };
  return { calls, db, auth, options, api: createApi(options) };
}
const req = (
  path: string,
  body: unknown = {},
  headers: Record<string, string> = { authorization: "Bearer valid" },
) =>
  new Request(`http://localhost/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

test("girişsiz ve bozuk token işlem yapamaz", async () => {
  const f = fixture();
  assert.equal((await f.api(req("command", {}, {}))).status, 401);
  assert.equal(
    (await f.api(req("command", {}, { authorization: "Bearer fake-admin" })))
      .status,
    401,
  );
  assert.equal(f.calls.length, 0);
});
test("çalışan oturum başlangıcı yalnız izinli dönem ve kaynak bilgisi taşır", async () => {
  const f = fixture("employee");
  const response = await f.api(req("session"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    role: "employee",
    revision: "5",
    currentMonth: "2027-02",
    periods: state().periods,
    sourceStatus: "success",
    sourceSyncedAt: state().sourceSyncedAt,
  });
  assert.equal((await f.api(req("session", {}, {}))).status, 401);
});
for (const route of ["command", "admin-state", "review", "finalize", "audit"])
  test(`çalışan yönetici yoluna erişemez: ${route}`, async () => {
    const f = fixture("employee");
    const response = await f.api(
      req(route, { actor: "forged-admin", role: "admin" }),
    );
    assert.equal(response.status, 403);
    assert.equal(
      f.calls.some((call) => call.name === "efor_admin_command"),
      false,
    );
  });
test("güncel allowlist kontrolü devre dışı hesabı reddeder", async () => {
  const f = fixture();
  f.db.rpc = async () => {
    throw new ServiceError("forbidden", 403);
  };
  assert.equal(
    (await createApi(f.options)(req("board", { month: "2026-12" }))).status,
    403,
  );
});
test("giriş rolü Auth metadata yerine DB hesabından gelir", async () => {
  const f = fixture("employee");
  const ok = await f.api(
    req(
      "login",
      { username: "cronbi-ekip", password: "synthetic-password" },
      {},
    ),
  );
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).role, "employee");
  const mismatch = await f.api(
    req(
      "login",
      { username: "cronbi-yonetici", password: "synthetic-password" },
      {},
    ),
  );
  assert.equal(mismatch.status, 401);
});
test("bilinmeyen kullanıcı ve yanlış parola aynı hata verir", async () => {
  const f = fixture();
  const responses = await Promise.all([
    f.api(
      req(
        "login",
        { username: "constructor", password: "synthetic-password" },
        {},
      ),
    ),
    f.api(req("login", { username: "cronbi-yonetici", password: "wrong" }, {})),
  ]);
  for (const response of responses) {
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "invalid_credentials" });
  }
});
test("deneme sınırında Auth çağrısı yapılmaz", async () => {
  const f = fixture();
  f.db.rpc = async <T>() => false as T;
  let signedIn = false;
  f.auth.signIn = async () => {
    signedIn = true;
    throw new Error();
  };
  assert.equal(
    (
      await createApi(f.options)(
        req("login", { username: "cronbi-ekip", password: "wrong" }, {}),
      )
    ).status,
    429,
  );
  assert.equal(signedIn, false);
});
test("origin ve gövde boyutu korunur", async () => {
  const f = fixture();
  assert.equal(
    (await f.api(req("board", {}, { origin: "https://other.example" }))).status,
    403,
  );
  assert.equal(
    (
      await f.api(
        req("login", { username: "x", password: "x".repeat(70000) }, {}),
      )
    ).status,
    413,
  );
  const preflight = await f.api(
    new Request("http://localhost/board", {
      method: "OPTIONS",
      headers: { origin: f.options.allowedOrigin },
    }),
  );
  assert.equal(preflight.status, 204);
});
test("aktarım anahtarı yönetici işlemi yetkisi değildir", async () => {
  const f = fixture();
  assert.equal(
    (
      await f.api(
        req("admin-state", {}, { "x-efor-ingest-key": f.options.ingestSecret }),
      )
    ).status,
    401,
  );
  assert.equal(
    (await f.api(req("ingest-begin", { requestKey: crypto.randomUUID() })))
      .status,
    403,
  );
});
test("hatalı aktarım kapatılır, eski kaynak başarı gibi sunulmaz", async () => {
  const f = fixture();
  const response = await f.api(
    req(
      "ingest-finish",
      { runId: crypto.randomUUID(), source: { broken: true } },
      { "x-efor-ingest-key": f.options.ingestSecret },
    ),
  );
  assert.equal(response.status, 400);
  assert.equal(f.calls.at(-1)!.parameters.error_code, "invalid_source");
});
test("aktarım hata kodu dizi olarak gönderilemez", async () => {
  const f = fixture();
  const response = await f.api(
    req(
      "ingest-finish",
      {
        runId: "11111111-1111-4111-8111-111111111111",
        errorCode: ["interrupted"],
      },
      { "x-efor-ingest-key": f.options.ingestSecret },
    ),
  );
  assert.equal(response.status, 400);
  assert.equal(f.calls.length, 0);
});
test("eski sürümle önizleme hesaplanıp kaydedilmez", async () => {
  const f = fixture();
  assert.equal(
    (await f.api(req("review", { month: "2026-12", revision: "4" }))).status,
    409,
  );
  assert.equal(
    f.calls.some((call) => call.name === "efor_save_review"),
    false,
  );
});
test("PostgREST 204 yanıtında boş RPC gövdesi JSON olarak okunmaz", async () => {
  const clients = createSupabaseClients(
    "http://localhost",
    "public",
    "private",
    async () => new Response(null, { status: 204 }),
  );
  for (const name of [
    "efor_begin_close",
    "efor_complete_close",
    "efor_size_finish",
  ])
    assert.equal(await clients.repository.rpc<void>(name, {}), undefined);
});
test("veritabanı hatası ham içeriği sızdırmaz", async () => {
  const clients = createSupabaseClients(
    "http://localhost",
    "public",
    "private",
    async () =>
      new Response(
        JSON.stringify({ message: "secret-value-in-database-error" }),
        { status: 400 },
      ),
  );
  await assert.rejects(
    () => clients.repository.rpc("efor_state", {}),
    (error) =>
      error instanceof ServiceError &&
      error.message === "database_request_failed",
  );
});
for (const command of [
  {
    type: "save_parameter",
    scope: "personal",
    scopeRef: "p",
    effectiveMonth: "2026-12",
    values: { targetHours: "100" },
  },
  {
    type: "save_parameter",
    scope: "default",
    effectiveMonth: "2026-12",
    values: {},
  },
  {
    type: "save_parameter",
    scope: "personal",
    scopeRef: "p",
    effectiveMonth: "2026-12",
    values: { fixedFeeMode: "gross" },
  },
  {
    type: "save_adjustment",
    memberId: "p",
    sourceMonth: "2026-12",
    targetMonth: "2026-12",
    amountNet: "5",
    direction: "credit",
    reason: "X",
    agreed: true,
  },
  { type: "save_title", name: "Title", appRole: "admin" },
  { type: "open_period", month: "2026-11" },
  {
    type: "assign_titles",
    memberIds: [],
    titleId: null,
    effectiveMonth: "2026-12",
  },
  {
    type: "assign_titles",
    memberIds: ["a", "a"],
    titleId: null,
    effectiveMonth: "2026-12",
  },
  {
    type: "assign_titles",
    memberIds: Array.from({ length: 201 }, (_, i) => String(i)),
    titleId: null,
    effectiveMonth: "2026-12",
  },
  {
    type: "assign_titles",
    memberIds: ["a"],
    titleId: null,
    effectiveMonth: "2026-12",
    appRole: "admin",
  },
  {
    type: "save_title_with_fees",
    name: "Level",
    effectiveMonth: "2026-12",
    values: { targetHours: "100" },
  },
  {
    type: "save_title_with_fees",
    name: "Level",
    effectiveMonth: "2026-11",
    values: {},
  },
  {
    type: "save_parameter",
    scope: "title",
    scopeRef: "11111111-1111-4111-8111-111111111111",
    effectiveMonth: "2026-12",
    values: { fixedFee: "100", fixedFeeMode: ["net"] },
  },
  {
    type: "save_adjustment",
    memberId: "p",
    sourceMonth: "2026-11",
    targetMonth: "2026-12",
    amountNet: "5",
    direction: ["credit"],
    reason: "X",
    agreed: true,
  },
])
  test(`hatalı komut reddedilir: ${JSON.stringify(command)}`, () =>
    assert.throws(() => validateCommand(command)));
test("JSON medya türü benzer metinlerle taklit edilemez; charset kabul edilir", async () => {
  const f = fixture();
  assert.equal(
    (
      await f.api(
        req(
          "board",
          { month: "2026-12" },
          {
            authorization: "Bearer valid",
            "content-type": "application/jsonx",
          },
        ),
      )
    ).status,
    415,
  );
  assert.equal(
    (
      await f.api(
        req(
          "board",
          { month: "2026-12" },
          {
            authorization: "Bearer valid",
            "content-type": "application/json; charset=utf-8",
          },
        ),
      )
    ).status,
    200,
  );
});
test("sıfır kişisel fiyat ve boş istisna silme korunur", () => {
  assert.deepEqual(
    validateCommand({
      type: "save_parameter",
      scope: "personal",
      scopeRef: "p",
      effectiveMonth: "2026-12",
      values: { hourlyRate: "0" },
    }).values,
    { hourlyRate: "0" },
  );
  assert.deepEqual(
    validateCommand({
      type: "save_parameter",
      scope: "personal",
      scopeRef: "p",
      effectiveMonth: "2026-12",
      values: {},
    }).values,
    {},
  );
});
test("bileşik title ücretleri aynı kesin doğrulayıcıyı kullanır; toplu seçim sıralanır", () => {
  assert.deepEqual(
    validateCommand({
      type: "save_title_with_fees",
      name: "Level",
      effectiveMonth: "2026-12",
      values: { fixedFee: "0", fixedFeeMode: "net" },
    }),
    {
      type: "save_title_with_fees",
      id: null,
      name: "Level",
      effectiveMonth: "2026-12",
      values: { fixedFee: "0", fixedFeeMode: "net" },
    },
  );
  assert.deepEqual(
    validateCommand({
      type: "assign_titles",
      memberIds: ["b", "a"],
      titleId: null,
      effectiveMonth: "2026-12",
    }).memberIds,
    ["a", "b"],
  );
});

test("ücret önizlemesi yapılandırma kaynağını korur ve kayıt yapmaz", async () => {
  const f = fixture();
  const original = f.db.rpc;
  f.db.rpc = async <T>(
    name: string,
    parameters: Record<string, unknown>,
  ): Promise<T> => {
    if (name === "efor_preview_command") {
      const before = state(),
        after = state();
      after.parameters.push({
        id: "personal",
        scope: "personal",
        scope_ref: "person-a",
        effective_month: "2026-12",
        revision: 1,
        values: { hourlyRate: "0" },
      });
      return {
        revision: "5",
        before,
        after,
        proposed: { id: "personal", revision: "6" },
      } as T;
    }
    return original<T>(name, parameters);
  };
  const response = await createApi(f.options)(
    req("preview-command", {
      revision: "5",
      command: {
        type: "save_parameter",
        scope: "personal",
        scopeRef: "person-a",
        effectiveMonth: "2026-12",
        values: { hourlyRate: "0" },
      },
    }),
  );
  assert.equal(response.status, 200);
  const preview = await response.json();
  assert.equal(preview.impactStatus, "calculated");
  assert.equal(preview.impact.after[0].invoice.hourlyRateCents, "0");
  assert.equal(
    f.calls.some((call) => call.name === "efor_admin_command"),
    false,
  );
});

test("yabancı anahtar hatasında özel kayıt bilgisi açığa çıkarılmadan alan hatası döner", async () => {
  const clients = createSupabaseClients(
    "http://localhost",
    "public",
    "private",
    async () =>
      new Response(
        JSON.stringify({ code: "23503", message: "private-member-details" }),
        { status: 400 },
      ),
  );
  await assert.rejects(
    () => clients.repository.rpc("efor_admin_command", {}),
    (error) =>
      error instanceof ServiceError &&
      error.message === "invalid_reference" &&
      error.status === 409,
  );
});

test("doğrudan PostgreSQL hatası ve PostgREST hatası aynı güvenli 403 sözleşmesine çevrilir", async () => {
  const { databaseError } = await import("../../src/server/repository.ts");
  const native = Object.assign(new Error("forbidden"), { code: "P0001" });
  for (const original of [native, { message: "forbidden", code: "P0001" }]) {
    const error = databaseError(original);
    assert.equal(error.message, "forbidden");
    assert.equal(error.status, 403);
  }
  assert.equal(
    databaseError({ message: "sensitive private detail", code: "XXXXX" })
      .message,
    "database_request_failed",
  );
});

test("Plane yenileme çalışan/girişsiz kullanıcıya kapalıdır; yönetici ve gece anahtarı ayrı doğrulanır", async () => {
  const key = "11111111-1111-4111-8111-111111111111";
  const calls: string[] = [];
  const refreshSource = async (requestKey: string) => {
    calls.push(requestKey);
    return { status: "success" };
  };
  for (const role of ["employee", "admin"]) {
    const f = fixture(role),
      api = createApi({ ...f.options, refreshSource });
    assert.equal(
      (await api(req("refresh-source", { requestKey: key }, {}))).status,
      401,
    );
    assert.equal(
      (await api(req("refresh-source", { requestKey: key }))).status,
      role === "admin" ? 200 : 403,
    );
  }
  const f = fixture(),
    api = createApi({ ...f.options, refreshSource });
  const secret = { "x-efor-ingest-key": f.options.ingestSecret };
  assert.equal(
    (await api(req("ingest-refresh", { requestKey: key }))).status,
    403,
  );
  assert.equal(
    (
      await api(
        req(
          "ingest-refresh",
          { requestKey: key },
          { ...secret, origin: f.options.allowedOrigin },
        ),
      )
    ).status,
    403,
  );
  assert.equal(
    (await api(req("refresh-source", { requestKey: key }, secret))).status,
    401,
  );
  assert.equal(
    (await api(req("ingest-refresh", { requestKey: "invalid" }, secret)))
      .status,
    400,
  );
  assert.equal(
    (await api(req("ingest-refresh", { requestKey: key }, secret))).status,
    200,
  );
  assert.equal(calls.length, 2);
  assert.equal(
    (await f.api(req("refresh-source", { requestKey: key }))).status,
    503,
  );
});

for (const [role, alias, email] of [
  ["employee", "cronbi-ekip", "employee@example.test"],
  ["admin", "cronbi-yonetici", "admin@example.test"],
] as const)
  test(`${role} kısa adı ve tanımlı e-postası aynı Auth hesabını ve deneme sayacını kullanır`, async () => {
    const f = fixture(role),
      signedEmails: string[] = [];
    const signIn = f.auth.signIn;
    f.auth.signIn = async (email, password) => {
      signedEmails.push(email);
      return signIn(email, password);
    };
    for (const username of [alias, email, `  ${email.toUpperCase()}  `]) {
      const response = await f.api(
        req("login", { username, password: "synthetic-password" }, {}),
      );
      assert.equal(response.status, 200);
      assert.equal((await response.json()).role, role);
    }
    assert.deepEqual(signedEmails, [email, email, email]);
    const buckets = f.calls
      .filter((c) => c.name === "efor_login_limit")
      .map((c) => c.parameters.bucket_key);
    assert.equal(buckets[1], buckets[3]);
    assert.equal(buckets[3], buckets[5]);
  });

test("kısa ad/e-posta değiştirerek hesap deneme sınırı aşılamaz", async () => {
  const f = fixture("employee"),
    counts = new Map<unknown, number>();
  const rpc = f.db.rpc;
  f.db.rpc = async <T>(name: string, parameters: Record<string, unknown>) => {
    if (name === "efor_login_limit") {
      // Global budget remains ample; the account bucket is the limiting one.
      const call = f.calls.filter((c) => c.name === "efor_login_limit").length;
      f.calls.push({ name, parameters });
      if (call % 2 === 0) return true as T;
      const count = (counts.get(parameters.bucket_key) ?? 0) + 1;
      counts.set(parameters.bucket_key, count);
      return (count <= 2) as T;
    }
    return rpc<T>(name, parameters);
  };
  let authCalls = 0;
  const signIn = f.auth.signIn;
  f.auth.signIn = async (...args) => {
    authCalls++;
    return signIn(...args);
  };
  for (const [username, status] of [
    ["cronbi-ekip", 200],
    ["employee@example.test", 200],
    ["EMPLOYEE@EXAMPLE.TEST", 429],
  ] as const)
    assert.equal(
      (
        await f.api(
          req("login", { username, password: "synthetic-password" }, {}),
        )
      ).status,
      status,
    );
  assert.equal(authCalls, 2);
});

test("e-posta girişi tanımsız hesabı, yanlış parolayı veya yanlış DB rolünü kabul etmez", async () => {
  const f = fixture("employee");
  for (const [username, password] of [
    ["unlisted@example.test", "synthetic-password"],
    ["employee@example.test", "wrong"],
    ["admin@example.test", "synthetic-password"],
  ]) {
    const response = await f.api(req("login", { username, password }, {}));
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "invalid_credentials" });
  }
});

test("e-posta girişinde parola kenar boşlukları temizlenmez", async () => {
  const f = fixture("employee");
  let received = "";
  f.auth.signIn = async (_email, password) => {
    received = password;
    throw new ServiceError("invalid_credentials", 401);
  };
  assert.equal(
    (
      await f.api(
        req(
          "login",
          { username: "employee@example.test", password: " password " },
          {},
        ),
      )
    ).status,
    401,
  );
  assert.equal(received, " password ");
});

test("iki hesabın çakışan e-postası veya kısa ad/e-posta kimliği sessizce seçilmez", () => {
  const f = fixture();
  for (const aliases of [
    new Map([
      ["team", { email: "same@example.test", role: "employee" as const }],
      ["admin", { email: " SAME@example.test ", role: "admin" as const }],
    ]),
    new Map([
      ["team", { email: "admin@example.test", role: "employee" as const }],
      [
        "admin@example.test",
        { email: "other@example.test", role: "admin" as const },
      ],
    ]),
  ])
    assert.throws(() => createApi({ ...f.options, aliases }), {
      message: "invalid_server_configuration",
    });
});
