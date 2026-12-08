import { test } from "node:test";
import assert from "node:assert/strict";
import { triggerPlaneSync } from "../../scripts/sync-plane.ts";
const api = "https://test.supabase.co/functions/v1/efor-api",
  secret = "s".repeat(64);
test("gece tetikleyicisi yalnız aktarım anahtarını gönderir; yanıt kaybında aynı anahtar tekrar kullanılır", async () => {
  const calls: Request[] = [];
  await triggerPlaneSync(api, secret, async (input, init) => {
    calls.push(new Request(input, init));
    if (calls.length === 1) throw new Error("network");
    return Response.json({ status: "success" });
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.url, `${api}/ingest-refresh`);
  assert.equal(calls[0]!.headers.get("x-efor-ingest-key"), secret);
  assert.equal(await calls[0]!.text(), await calls[1]!.text());
});
test("HTTP veya uygulama hatası başarı sayılmaz; iç hata ve anahtar dışarı taşınmaz", async () => {
  await assert.rejects(
    triggerPlaneSync(api, secret, async () =>
      Response.json({ private: "PRIVATE" }, { status: 503 }),
    ),
    { message: "sync_http_503" },
  );
  await assert.rejects(
    triggerPlaneSync(api, secret, async () =>
      Response.json({ status: "failed" }),
    ),
    { message: "sync_invalid_response" },
  );
  await assert.rejects(
    triggerPlaneSync(api, secret, async () => {
      throw new Error(secret);
    }),
    { message: "sync_connection_failed" },
  );
  for (const address of [
    "http://example.test/functions/v1/efor-api",
    `${api}?token=secret`,
    "https://user:pass@example.test/functions/v1/efor-api",
  ])
    await assert.rejects(triggerPlaneSync(address, secret), /invalid_sync_url/);
});

test("Pages yayını eksik, gizli veya farklı projeye ait bağlantı ayarıyla başlayamaz", async () => {
  const { checkPublicConfiguration } =
    await import("../../scripts/check-public-config.ts");
  const env = {
    VITE_SUPABASE_URL: "https://test.supabase.co",
    VITE_EFOR_API_URL: api,
    VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
  };
  assert.doesNotThrow(() => checkPublicConfiguration(env));
  for (const change of [
    { VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_private" },
    { VITE_SUPABASE_URL: "http://test.supabase.co" },
    { VITE_EFOR_API_URL: "https://other.supabase.co/functions/v1/efor-api" },
    { VITE_SUPABASE_PUBLISHABLE_KEY: undefined },
  ])
    assert.throws(() => checkPublicConfiguration({ ...env, ...change }));
});
