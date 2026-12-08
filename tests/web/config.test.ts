import { test } from "node:test";
import assert from "node:assert/strict";
import config from "../../vite.config.ts";

function configuration(key: string, url = "http://127.0.0.1:58321") {
  const names = [
    "VITE_SUPABASE_PUBLISHABLE_KEY",
    "VITE_SUPABASE_URL",
    "VITE_EFOR_API_URL",
  ];
  const previous = names.map((name) => process.env[name]);
  try {
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = key;
    process.env.VITE_SUPABASE_URL = url;
    process.env.VITE_EFOR_API_URL =
      "http://127.0.0.1:58321/functions/v1/efor-api";
    assert.equal(typeof config, "function");
    if (typeof config !== "function") throw new Error("invalid_config");
    return config({
      command: "build",
      mode: "test",
      isSsrBuild: false,
      isPreview: false,
    });
  } finally {
    names.forEach((name, i) => {
      if (previous[i] === undefined) delete process.env[name];
      else process.env[name] = previous[i];
    });
  }
}
test("sunucu anahtarı veya URL içinde kimlik bilgisi ön yüz derlemesine alınamaz", () => {
  const opaque = "sb_secret_not_a_real_key";
  const jwt = `header.${Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url")}.signature`;
  for (const key of [opaque, jwt])
    assert.throws(
      () => configuration(key),
      (error) =>
        error instanceof Error &&
        /server key/.test(error.message) &&
        !error.message.includes(key),
    );
  assert.throws(
    () =>
      configuration(
        "sb_publishable_example",
        "https://user:password@example.test",
      ),
    /cannot contain credentials/,
  );
});
test("yayınlanabilir anahtar ve Pages alt yoluna uygun build kabul edilir", () => {
  const result = configuration("sb_publishable_example");
  assert.ok(
    result &&
      typeof result === "object" &&
      "base" in result &&
      result.base === "./",
  );
});
