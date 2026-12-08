import { test, before } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { dashboardBundle } from "../../scripts/dashboard-bundle.ts";
import { createApi } from "../../src/server/api.ts";
import { createSupabaseClients } from "../../src/server/repository.ts";
import { importPlane } from "../../src/ingest/import.ts";
import { state } from "../fixtures/server-state.ts";

let code: string;
before(async () => {
  code = await dashboardBundle();
});
const base = "https://local-project.example.test";
const origin = "https://pages.example.test";
const employeeEmail = "employee@example.test";
const adminEmail = "admin@example.test";
const publicKey = "sb_publishable_test_fixture";
const serverKey = "sb_secret_test_fixture";
type Handler = (request: Request) => Promise<Response>;

function fixture(modern: boolean) {
  const values: Record<string, string> = {
    SUPABASE_URL: base,
    EFOR_EMPLOYEE_ALIAS: "cronbi-ekip",
    EFOR_EMPLOYEE_EMAIL: employeeEmail,
    EFOR_ADMIN_ALIAS: "cronbi-yonetim",
    EFOR_ADMIN_EMAIL: adminEmail,
    EFOR_LOGIN_SALT: "s".repeat(64),
    EFOR_INGEST_SECRET: "i".repeat(64),
    EFOR_ALLOWED_ORIGIN: origin,
    EFOR_PLANE_BASE_URL: "https://plane.example.test",
    EFOR_PLANE_WORKSPACE: "fixture",
    EFOR_PLANE_PROJECT_ID: "11111111-1111-4111-8111-111111111111",
    EFOR_PLANE_API_KEY: "private-plane-fixture-key",
    ...(modern
      ? {
          SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: publicKey }),
          SUPABASE_SECRET_KEYS: JSON.stringify({ default: serverKey }),
        }
      : {
          SUPABASE_ANON_KEY: publicKey,
          SUPABASE_SERVICE_ROLE_KEY: serverKey,
        }),
  };
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin === "https://plane.example.test") {
      assert.equal(request.method, "GET");
      assert.equal(request.headers.get("x-api-key"), values.EFOR_PLANE_API_KEY);
      const endpoint = url.pathname.split("/").filter(Boolean).at(-1);
      if (endpoint === values.EFOR_PLANE_PROJECT_ID)
        return Response.json({ id: endpoint, identifier: "TEST" });
      if (endpoint === "members") return Response.json([]);
      if (endpoint === "states") return Response.json([]);
      if (endpoint === "labels") return Response.json([]);
      if (endpoint === "work-items")
        return Response.json({
          results: [],
          total_count: 0,
          next_page_results: false,
        });
      throw new Error("Unexpected Plane fixture URL");
    }
    assert.equal(url.origin, base);
    assert.equal(
      request.headers.get("apikey"),
      url.pathname.startsWith("/rest/") ? serverKey : publicKey,
    );
    calls.push(url.pathname);
    if (url.pathname === "/auth/v1/token") {
      const { email, password } = await request.json();
      if (
        password !== "synthetic-password" ||
        ![employeeEmail, adminEmail].includes(email)
      )
        return Response.json({ error: "invalid" }, { status: 400 });
      return Response.json({
        access_token: email === adminEmail ? "admin-valid" : "employee-valid",
        refresh_token: "test-refresh",
        expires_in: 3600,
        token_type: "bearer",
      });
    }
    if (url.pathname === "/auth/v1/user") {
      const token = request.headers.get("authorization");
      if (
        !["Bearer employee-valid", "Bearer admin-valid"].includes(token ?? "")
      )
        return Response.json({ error: "invalid" }, { status: 401 });
      return Response.json({
        id: token === "Bearer admin-valid" ? "admin-id" : "employee-id",
        user_metadata: { role: "admin" },
      });
    }
    const name = url.pathname.split("/").at(-1);
    const body = await request.json();
    if (name === "efor_login_limit") return Response.json(true);
    if (name === "efor_account")
      return Response.json({
        role: body.actor === "admin-id" ? "admin" : "employee",
      });
    if (name === "efor_state") return Response.json(state());
    if (name === "efor_begin_import")
      return Response.json({ id: "run-id", status: "running" });
    if (name === "efor_finish_import") {
      assert.equal(body.run_id, "run-id");
      return Response.json({ status: "success", revision: "6" });
    }
    throw new Error(`Unexpected test endpoint: ${url.pathname}`);
  };
  const options = {
    ...createSupabaseClients(base, publicKey, serverKey, fetcher),
    aliases: new Map([
      ["cronbi-ekip", { email: employeeEmail, role: "employee" as const }],
      ["cronbi-yonetim", { email: adminEmail, role: "admin" as const }],
    ]),
    loginSalt: values.EFOR_LOGIN_SALT!,
    ingestSecret: values.EFOR_INGEST_SECRET!,
    allowedOrigin: origin,
  };
  const originalClients = createSupabaseClients(
    base,
    publicKey,
    serverKey,
    fetcher,
  );
  const refreshSource = (requestKey: string) =>
    importPlane(
      originalClients.repository,
      {
        baseUrl: values.EFOR_PLANE_BASE_URL!,
        workspace: values.EFOR_PLANE_WORKSPACE!,
        projectId: values.EFOR_PLANE_PROJECT_ID!,
        apiKey: values.EFOR_PLANE_API_KEY!,
      },
      requestKey,
      (config) =>
        import("../../src/ingest/plane.ts").then(({ readPlane }) =>
          readPlane(config, { fetcher }),
        ),
    );
  let bundled: Handler | undefined;
  runInNewContext(
    code,
    {
      Deno: {
        env: { get: (name: string) => values[name] },
        serve: (handler: Handler) => {
          assert.equal(bundled, undefined);
          bundled = handler;
        },
      },
      Request,
      Response,
      URL,
      TextEncoder,
      TextDecoder,
      Uint8Array,
      AbortSignal,
      setTimeout,
      clearTimeout,
      crypto,
      fetch: fetcher,
    },
    { timeout: 2000 },
  );
  assert.ok(bundled);
  return { bundled, original: createApi({ ...options, refreshSource }), calls };
}

for (const modern of [true, false])
  test(`tek dosya paket ${modern ? "yeni" : "eski"} anahtarla asıl API ile aynı sonucu verir`, async () => {
    const f = fixture(modern);
    const cases: {
      path: string;
      body?: unknown;
      headers?: Record<string, string>;
      method?: string;
      status: number;
    }[] = [
      { path: "session", status: 401 },
      {
        path: "refresh-source",
        body: { requestKey: "11111111-1111-4111-8111-111111111111" },
        headers: { authorization: "Bearer admin-valid" },
        status: 200,
      },
      {
        path: "refresh-source",
        body: { requestKey: "11111111-1111-4111-8111-111111111111" },
        headers: { authorization: "Bearer employee-valid" },
        status: 403,
      },
      {
        path: "ingest-refresh",
        body: { requestKey: "11111111-1111-4111-8111-111111111111" },
        headers: { "x-efor-ingest-key": "i".repeat(64) },
        status: 200,
      },
      {
        path: "session",
        headers: { authorization: "Bearer invalid" },
        status: 401,
      },
      {
        path: "session",
        headers: { authorization: "Bearer employee-valid" },
        status: 200,
      },
      {
        path: "admin-state",
        headers: { authorization: "Bearer employee-valid" },
        status: 403,
      },
      {
        path: "admin-state",
        headers: { authorization: "Bearer admin-valid" },
        status: 200,
      },
      {
        path: "board",
        body: { month: "2026-12" },
        headers: { authorization: "Bearer employee-valid" },
        status: 200,
      },
      {
        path: "login",
        body: { username: "cronbi-ekip", password: "synthetic-password" },
        status: 200,
      },
      {
        path: "login",
        body: { username: "cronbi-yonetim", password: "synthetic-password" },
        status: 200,
      },
      ...[employeeEmail, adminEmail, `  ${employeeEmail.toUpperCase()}  `].map(
        (username) => ({
          path: "login",
          body: { username, password: "synthetic-password" },
          status: 200,
        }),
      ),
      {
        path: "login",
        body: {
          username: "unlisted@example.test",
          password: "synthetic-password",
        },
        status: 401,
      },
      {
        path: "login",
        body: { username: adminEmail, password: "wrong" },
        status: 401,
      },
      {
        path: "login",
        body: { username: "cronbi-ekip", password: "wrong" },
        status: 401,
      },
      {
        path: "login",
        body: { username: "unknown", password: "synthetic-password" },
        status: 401,
      },
      {
        path: "ingest-begin",
        body: { requestKey: "11111111-1111-4111-8111-111111111111" },
        headers: { authorization: "Bearer admin-valid" },
        status: 403,
      },
      {
        path: "session",
        headers: { origin: "https://wrong.example.test" },
        status: 403,
      },
      { path: "session", headers: { origin }, method: "OPTIONS", status: 204 },
    ];
    for (const c of cases) {
      const request = () =>
        new Request(`${base}/functions/v1/efor-api/${c.path}`, {
          method: c.method ?? "POST",
          headers: { "content-type": "application/json", ...c.headers },
          ...(c.method === "OPTIONS"
            ? {}
            : { body: JSON.stringify(c.body ?? {}) }),
        });
      const actual = await f.bundled(request()),
        expected = await f.original(request());
      assert.equal(actual.status, c.status, c.path);
      assert.equal(actual.status, expected.status, c.path);
      assert.equal(await actual.text(), await expected.text(), c.path);
      assert.deepEqual([...actual.headers], [...expected.headers], c.path);
    }
  });

test("panel paketi importsuz ve sırsızdır; yeniden üretim birebir aynıdır", async () => {
  assert.equal(code, await dashboardBundle());
  assert.doesNotMatch(code, /^\s*(import\s|export\s)/m);
  assert.doesNotMatch(
    code,
    /sourceMappingURL|node:|\.local\/|cloud-functions\.env|test_fixture|cronbi-ekip@cronbi\.com/,
  );
});
