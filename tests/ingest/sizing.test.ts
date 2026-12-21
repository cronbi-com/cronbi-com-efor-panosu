import { test } from "node:test";
import assert from "node:assert/strict";
import { resizePlaneTasks } from "../../src/ingest/sizing.ts";
import type { SizingOperation } from "../../src/server/state.ts";
import type { Repository } from "../../src/server/repository.ts";

const project = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const task = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const old = "11111111-1111-4111-8111-111111111111";
const medium = "22222222-2222-4222-8222-222222222222";
const automation = "33333333-3333-4333-8333-333333333333";
const small = "44444444-4444-4444-8444-444444444444";
const config = {
  baseUrl: "https://plane.example.test",
  workspace: "fixture",
  projectId: project,
  apiKey: "private-fixture-key",
};
const edit = {
  requestKey: "55555555-5555-4555-8555-555555555555",
  taskKey: JSON.stringify([project, task]),
  size: "M" as const,
  expectedLabels: [old, automation].sort(),
};

function fixture() {
  let labels = [old, automation],
    reads = 0,
    writes = 0,
    revision = 1;
  const operations = new Map<string, SizingOperation>();
  let behavior: "normal" | "forbidden" | "timeout" | "conflict" = "normal";
  const db: Repository = {
    async rpc<T>(name: string, p: Record<string, unknown>) {
      if (name === "efor_state") return { revision: String(revision) } as T;
      if (name === "efor_size_begin") {
        const prior = operations.get(String(p.request_key));
        if (prior) return { ...prior, created: false } as T;
        const op: SizingOperation = {
          request_key: String(p.request_key),
          actor_id: String(p.actor),
          month: String(p.target_month),
          task_key: String(p.task_key),
          size: p.target_size as "M",
          expected_labels: p.expected_labels as string[],
          target_labels: p.target_labels as string[],
          status: "writing",
          started_at: new Date().toISOString(),
          finished_at: null,
        };
        operations.set(op.request_key, op);
        revision++;
        return { ...op, created: true } as T;
      }
      if (name === "efor_size_finish") {
        operations.get(String(p.request_key))!.status =
          p.result_status as SizingOperation["status"];
        revision++;
        return undefined as T;
      }
      throw new Error("Unexpected RPC");
    },
  };
  const fetcher: typeof fetch = async (input, init) => {
    const req = new Request(input, init),
      url = new URL(req.url);
    assert.equal(url.origin, config.baseUrl);
    assert.equal(req.headers.get("x-api-key"), config.apiKey);
    if (url.pathname.endsWith("/labels/"))
      return Response.json([
        { id: old, name: "LG" },
        { id: medium, name: "M" },
        { id: automation, name: "otomasyon" },
        { id: small, name: "S" },
      ]);
    assert.ok(url.pathname.endsWith(`/work-items/${task}/`));
    if (req.method === "GET") {
      reads++;
      if (behavior === "conflict" && reads === 2)
        labels = [old, automation, small];
      return Response.json({
        id: task,
        labels: reads % 2 ? labels.map((id) => ({ id })) : labels,
      });
    }
    assert.equal(req.method, "PATCH");
    writes++;
    const body = await req.json();
    assert.deepEqual(Object.keys(body), ["labels"]);
    if (behavior === "forbidden")
      return Response.json({ secret: "must-not-leak" }, { status: 403 });
    labels = body.labels;
    if (behavior === "timeout") throw new Error("private network details");
    return Response.json({ id: task });
  };
  return {
    db,
    fetcher,
    operations,
    write: () => writes,
    labels: () => labels,
    behavior: (b: typeof behavior) => {
      behavior = b;
    },
    mutate: (v: string[]) => {
      labels = v;
    },
  };
}
test("boy yazması yalnız görev etiketlerini değiştirir; otomasyon etiketi korunur ve UUID/nesne biçimleri okunur", async () => {
  const f = fixture();
  await resizePlaneTasks(
    f.db,
    config,
    "actor",
    "2026-12",
    "1",
    [edit],
    f.fetcher,
  );
  assert.deepEqual(f.labels(), [medium, automation].sort());
  assert.equal(f.write(), 1);
  assert.equal(f.operations.get(edit.requestKey)!.status, "verified");
});
test("PATCH yanıtı kaybolursa tekrar yazılmaz; aynı işlem GET ile doğrulanır", async () => {
  const f = fixture();
  f.behavior("timeout");
  await assert.rejects(
    () =>
      resizePlaneTasks(
        f.db,
        config,
        "actor",
        "2026-12",
        "1",
        [edit],
        f.fetcher,
      ),
    /plane_write_uncertain/,
  );
  assert.equal(f.operations.get(edit.requestKey)!.status, "uncertain");
  assert.equal(f.write(), 1);
  await resizePlaneTasks(
    f.db,
    config,
    "actor",
    "2026-12",
    "1",
    [edit],
    f.fetcher,
  );
  assert.equal(f.operations.get(edit.requestKey)!.status, "verified");
  assert.equal(f.write(), 1);
});
test("yetki hatası güvenli ve tamamlanmamış durum döndürür; iç hata veya anahtar sızmaz", async () => {
  const f = fixture();
  f.behavior("forbidden");
  await assert.rejects(
    () =>
      resizePlaneTasks(
        f.db,
        config,
        "actor",
        "2026-12",
        "1",
        [edit],
        f.fetcher,
      ),
    (e) => e instanceof Error && e.message === "plane_write_forbidden",
  );
  assert.deepEqual(f.labels(), [old, automation]);
  assert.equal(f.operations.get(edit.requestKey)!.status, "failed");
});
test("görev etiketleri okumalar arasında değişirse PATCH yapılmaz", async () => {
  const f = fixture();
  f.behavior("conflict");
  await assert.rejects(
    () =>
      resizePlaneTasks(
        f.db,
        config,
        "actor",
        "2026-12",
        "1",
        [edit],
        f.fetcher,
      ),
    /plane_task_changed/,
  );
  assert.equal(f.write(), 0);
  assert.equal(f.operations.get(edit.requestKey)!.status, "failed");
  assert.ok(f.labels().includes(automation));
});
test("belirsiz işlem hâlâ doğrulanamıyorsa ikinci PATCH gönderilmez", async () => {
  const f = fixture();
  f.behavior("timeout");
  await assert.rejects(() =>
    resizePlaneTasks(f.db, config, "actor", "2026-12", "1", [edit], f.fetcher),
  );
  f.mutate([old, automation]);
  await assert.rejects(
    () =>
      resizePlaneTasks(
        f.db,
        config,
        "actor",
        "2026-12",
        "1",
        [edit],
        f.fetcher,
      ),
    /plane_write_uncertain/,
  );
  assert.equal(f.write(), 1);
});
test("farklı projedeki görev, güvensiz adres ve eksik boy etiketi yazmaya dönüşmez", async () => {
  const f = fixture();
  await assert.rejects(
    () =>
      resizePlaneTasks(
        f.db,
        config,
        "actor",
        "2026-12",
        "1",
        [{ ...edit, taskKey: JSON.stringify([task, task]) }],
        f.fetcher,
      ),
    /invalid_task_selection/,
  );
  await assert.rejects(
    () =>
      resizePlaneTasks(
        f.db,
        { ...config, baseUrl: "http://plane.example.test" },
        "actor",
        "2026-12",
        "1",
        [edit],
        f.fetcher,
      ),
    /source_not_configured/,
  );
  await assert.rejects(
    () =>
      resizePlaneTasks(
        f.db,
        config,
        "actor",
        "2026-12",
        "1",
        [{ ...edit, size: "L" }],
        f.fetcher,
      ),
    /size_label_not_found/,
  );
  assert.equal(f.write(), 0);
});
test("eski belirsiz işlem yönetici onayıyla güncel kayda bırakılır; PATCH tekrarlanmaz", async () => {
  const f = fixture();
  f.behavior("timeout");
  await assert.rejects(() =>
    resizePlaneTasks(f.db, config, "actor", "2026-12", "1", [edit], f.fetcher),
  );
  f.mutate([old, automation]);
  await assert.rejects(
    () =>
      resizePlaneTasks(
        f.db,
        config,
        "actor",
        "2026-12",
        "1",
        [edit],
        f.fetcher,
        true,
      ),
    /plane_write_uncertain/,
  );
  f.operations.get(edit.requestKey)!.started_at = new Date(
    Date.now() - 240000,
  ).toISOString();
  await resizePlaneTasks(
    f.db,
    config,
    "actor",
    "2026-12",
    "1",
    [edit],
    f.fetcher,
    true,
  );
  assert.equal(f.operations.get(edit.requestKey)!.status, "failed");
  assert.equal(f.write(), 1);
});
