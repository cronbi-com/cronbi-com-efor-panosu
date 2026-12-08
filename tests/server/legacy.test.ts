import { test } from "node:test";
import assert from "node:assert/strict";
import { createApi } from "../../src/server/api.ts";
import type { Repository } from "../../src/server/repository.ts";
import { state } from "../fixtures/server-state.ts";
import { legacyArchive } from "../fixtures/legacy.ts";

test("Kasım kesin arşivi V2 hesabına sokulmadan özgün gövdesiyle döner", async () => {
  const archive = legacyArchive();
  for (const payload of [
    archive,
    { format: "v1", legacy: archive, seenUnrated: [] },
  ]) {
    const repository: Repository = {
      async rpc<T>(name: string) {
        if (name === "efor_final") return payload as T;
        if (name === "efor_state") return state() as T;
        if (name === "efor_account") return { role: "employee" } as T;
        throw new Error("unexpected_test_rpc");
      },
    };
    const api = createApi({
      repository,
      auth: {
        async verify() {
          return "synthetic-user";
        },
        async signIn() {
          throw new Error("unused");
        },
      },
      aliases: new Map([
        ["team", { email: "team@example.test", role: "employee" as const }],
        ["admin", { email: "admin@example.test", role: "admin" as const }],
      ]),
      loginSalt: "s".repeat(64),
      ingestSecret: "i".repeat(64),
      allowedOrigin: "https://pages.example.test",
    });
    const result = await api(
      new Request("https://api.example.test/board", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer synthetic",
        },
        body: JSON.stringify({ month: "2026-11" }),
      }),
    );
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {
      month: "2026-11",
      phase: "final",
      format: "v1",
      legacy: archive,
    });
  }
});
