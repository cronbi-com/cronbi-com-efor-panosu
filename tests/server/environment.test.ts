import { test } from "node:test";
import assert from "node:assert/strict";
import { supabaseRuntimeKey } from "../../src/server/environment.ts";

for (const kind of ["publishable", "secret"] as const) {
  const collection =
    kind === "secret" ? "SUPABASE_SECRET_KEYS" : "SUPABASE_PUBLISHABLE_KEYS";
  const legacy =
    kind === "secret" ? "SUPABASE_SERVICE_ROLE_KEY" : "SUPABASE_ANON_KEY";
  test(`${kind}: yeni varsayılan, tek adlandırılmış ve eski yerel anahtar okunur`, () => {
    for (const map of [
      { default: "new-key", other: "other-key" },
      { named: "new-key" },
    ]) {
      const values: Record<string, string> = {
        [collection]: JSON.stringify(map),
        [legacy]: "old-key",
      };
      assert.equal(
        supabaseRuntimeKey((name) => values[name], kind),
        "new-key",
      );
    }
    for (const raw of [undefined, "{}"])
      assert.equal(
        supabaseRuntimeKey(
          (name) =>
            name === collection ? raw : name === legacy ? "old-key" : undefined,
          kind,
        ),
        "old-key",
      );
  });
  test(`${kind}: bozuk veya belirsiz koleksiyon sessiz seçilmez; hata sır taşımaz`, () => {
    for (const raw of [
      '{"default":42}',
      '{"default":""}',
      '["private-value"]',
      '"private-value"',
      "not-json-private-value",
      '{"one":"private-value","two":"other"}',
    ]) {
      assert.throws(
        () =>
          supabaseRuntimeKey(
            (name) => (name === collection ? raw : undefined),
            kind,
          ),
        (error) =>
          error instanceof Error && !error.message.includes("private-value"),
      );
    }
    assert.throws(
      () => supabaseRuntimeKey(() => undefined, kind),
      /Missing server configuration/,
    );
  });
}
