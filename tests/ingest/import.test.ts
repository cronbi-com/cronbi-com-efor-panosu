import { test } from "node:test";
import assert from "node:assert/strict";
import { importPlane } from "../../src/ingest/import.ts";
import type { Repository } from "../../src/server/repository.ts";
import type { PlaneRead } from "../../src/ingest/plane.ts";
import { snapshot, item } from "../fixtures/tasks.ts";
const config = {
  baseUrl: "https://plane.example.test",
  workspace: "test",
  projectId: "11111111-1111-4111-8111-111111111111",
  apiKey: "private-test-key",
};
function fixture(status = "running", finishFails = false) {
  const calls: { name: string; parameters: Record<string, unknown> }[] = [];
  const db: Repository = {
    async rpc<T>(name: string, parameters: Record<string, unknown>) {
      calls.push({ name, parameters });
      if (name === "efor_begin_import") return { id: "run-id", status } as T;
      if (finishFails) throw new Error("response_lost");
      return {
        status: parameters.error_code ? "failed" : "success",
        revision: "6",
      } as T;
    },
  };
  return { db, calls };
}
const source = {
  snapshot: {
    ...snapshot(item("1")),
    members: [...snapshot().members],
    items: [...snapshot(item("1")).items],
  },
  people: [],
  fetchedAt: "2026-12-08T00:00:00Z",
} as PlaneRead;
test("tam okuma başlatılan run kimliğiyle atomik tamamlanır; başarılı tekrar kaynak okumaz", async () => {
  const f = fixture();
  await importPlane(f.db, config, "request", async () => source);
  assert.equal(f.calls[1]!.parameters.run_id, "run-id");
  assert.equal(f.calls[1]!.parameters.source_payload, source.snapshot);
  const replay = fixture("success");
  assert.deepEqual(
    await importPlane(replay.db, config, "request", async () => {
      throw new Error("must_not_fetch");
    }),
    { status: "success", replayed: true },
  );
  assert.equal(replay.calls.length, 1);
});
test("eksik/bozuk kaynakta yalnız hata kaydedilir; son başarılı kaynak gönderilmez", async () => {
  for (const reader of [
    async () => {
      throw new Error("PRIVATE_KEY_AND_BODY");
    },
    async () => ({ ...source, snapshot: { ...source.snapshot, items: [{}] } }),
  ]) {
    const f = fixture();
    await assert.rejects(importPlane(f.db, config, "request", reader), {
      message: "source_fetch_failed",
      status: 502,
    });
    assert.deepEqual(f.calls[1]!.parameters, {
      run_id: "run-id",
      source_payload: null,
      error_code: "source_fetch_failed",
    });
  }
});
test("sonuç yanıtı kaybı başarılı kaydı başarısıza çevirmez; eski başarısız istek tekrar okunmaz", async () => {
  const f = fixture("running", true);
  await assert.rejects(
    importPlane(f.db, config, "request", async () => source),
    /response_lost/,
  );
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1]!.parameters.error_code, null);
  const failed = fixture("failed");
  await assert.rejects(
    importPlane(failed.db, config, "request", async () => source),
    { message: "source_fetch_failed" },
  );
  assert.equal(failed.calls.length, 1);
});
