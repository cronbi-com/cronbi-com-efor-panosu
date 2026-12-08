import { test } from "node:test";
import assert from "node:assert/strict";
import { readPlane, PlaneReadError } from "../../src/ingest/plane.ts";

const projectId = "11111111-1111-4111-8111-111111111111";
const config = {
  baseUrl: "https://plane.example.test",
  workspace: "test",
  projectId,
  apiKey: "private-test-key",
};
const task = (id: string, seq: number) => ({
  id,
  sequence_id: seq,
  name: "Synthetic",
  state: "done",
  assignees: ["p"],
  labels: [{ name: "S" }],
  parent: null,
  start_date: null,
  target_date: "2026-12-01",
  completed_at: "2026-12-01T10:00:00Z",
});
const page = (
  results: unknown[],
  total = 2,
  next = false,
  cursor = "next",
) => ({
  results,
  total_count: total,
  next_page_results: next,
  next_cursor: cursor,
});
function transport(
  change: (path: string, cursor: string | null, normal: unknown) => unknown = (
    _p,
    _c,
    normal,
  ) => normal,
) {
  const calls: URL[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(url);
    assert.equal(new Headers(init?.headers).get("X-API-Key"), config.apiKey);
    assert.equal(init?.redirect, "error");
    const path = url.pathname.split("/").filter(Boolean).at(-1)!;
    let normal: unknown;
    if (path === projectId) normal = { id: projectId, identifier: "TEST" };
    else if (path === "members")
      normal = [
        {
          id: "p",
          display_name: "Display",
          first_name: "Sample",
          last_name: "Person",
        },
      ];
    else if (path === "states")
      normal = [{ id: "done", name: "Done", group: "completed" }];
    else if (path === "labels") normal = [{ id: "s", name: "S" }];
    else if (path === "work-items")
      normal =
        url.searchParams.get("cursor") === "100:0:0"
          ? page([task("a", 1)], 2, true)
          : page([task("b", 2)]);
    else throw new Error("Unexpected URL");
    const result = change(path, url.searchParams.get("cursor"), normal);
    if (result instanceof Response) return result;
    return Response.json(result);
  };
  return { fetcher, calls };
}

test("tam Plane çekimi tüm imleçleri izler, sayıyı ve hesap sözleşmesini doğrular", async () => {
  const t = transport();
  const result = await readPlane(config, {
    fetcher: t.fetcher,
    now: () => new Date("2026-12-08T00:00:00Z"),
  });
  assert.equal(result.snapshot.items.length, 2);
  assert.equal(result.snapshot.codePrefix, "TEST");
  assert.deepEqual(result.people, [
    { memberId: "p", displayName: "Sample Person" },
  ]);
  assert.equal(result.fetchedAt, "2026-12-08T00:00:00.000Z");
  assert.equal(
    t.calls.filter((u) => u.pathname.endsWith("work-items/")).length,
    2,
  );
});

test("üye/etiket/durum sözlükleri de sayfalanabilir; boş tam görev listesi geçerlidir", async () => {
  const t = transport((path, _cursor, normal) =>
    path === "work-items"
      ? page([], 0)
      : Array.isArray(normal)
        ? page(normal, normal.length)
        : normal,
  );
  const result = await readPlane(config, { fetcher: t.fetcher });
  assert.equal(result.snapshot.items.length, 0);
  assert.equal(result.snapshot.members.length, 1);
});

const failures: [
  string,
  (path: string, cursor: string | null, normal: unknown) => unknown,
  RegExp,
][] = [
  [
    "değişen toplam",
    (p, c, n) =>
      p === "work-items" && c === "next" ? page([task("b", 2)], 3) : n,
    /plane_count_changed/,
  ],
  [
    "eksik kayıt",
    (p, c, n) => (p === "work-items" && c === "next" ? page([], 2) : n),
    /plane_incomplete_read/,
  ],
  [
    "yinelenen kayıt",
    (p, c, n) =>
      p === "work-items" && c === "next" ? page([task("a", 1)]) : n,
    /plane_duplicate_id/,
  ],
  [
    "imleç döngüsü",
    (p, _c, n) =>
      p === "work-items" ? page([task("a", 1)], 2, true, "100:0:0") : n,
    /plane_cursor_repeated/,
  ],
  [
    "eksik imleç",
    (p, _c, n) => (p === "work-items" ? page([task("a", 1)], 2, true, "") : n),
    /plane_cursor_missing/,
  ],
  [
    "eksik toplam",
    (p, _c, n) =>
      p === "work-items" ? { results: [], next_page_results: false } : n,
    /plane_count_missing/,
  ],
  [
    "görev listesi dizi",
    (p, _c, n) => (p === "work-items" ? [] : n),
    /plane_invalid_list/,
  ],
  [
    "yanlış proje",
    (p, _c, n) => (p === projectId ? { id: "wrong", identifier: "TEST" } : n),
    /plane_project_mismatch/,
  ],
  [
    "bozuk durum",
    (p, _c, n) =>
      p === "states" ? [{ id: "done", name: "Done", group: "unknown" }] : n,
    /plane_shape_unknown_state_group/,
  ],
  [
    "kopuk üst görev",
    (p, c, n) =>
      p === "work-items" && c === "next"
        ? page([{ ...task("b", 2), parent: "absent" }])
        : n,
    /plane_shape_missing_parent/,
  ],
  [
    "bozuk JSON",
    (p, _c, n) => (p === "work-items" ? new Response("not json") : n),
    /plane_invalid_json/,
  ],
  [
    "yetkisiz",
    (p, _c, n) =>
      p === "work-items"
        ? new Response("private-test-key", { status: 401 })
        : n,
    /plane_http_401/,
  ],
];
for (const [name, change, expected] of failures)
  test(`eksik/bozuk kaynak başarı olmaz: ${name}`, async () => {
    await assert.rejects(
      () => readPlane(config, { fetcher: transport(change).fetcher }),
      expected,
    );
  });

test("429 geçici hata beklenip yeniden denenir; anahtar hata çıktısına sızmaz", async () => {
  let attempts = 0;
  const pauses: number[] = [];
  const t = transport((path, _cursor, normal) =>
    path === projectId && attempts++ === 0
      ? new Response("private-test-key", {
          status: 429,
          headers: { "retry-after": "1" },
        })
      : normal,
  );
  await readPlane(config, {
    fetcher: t.fetcher,
    pause: async (ms) => {
      pauses.push(ms);
    },
  });
  assert.deepEqual(pauses, [1000]);
  await assert.rejects(
    () =>
      readPlane(config, {
        fetcher: async () => {
          throw new Error(config.apiKey);
        },
        pause: async () => {},
      }),
    (error) =>
      error instanceof PlaneReadError &&
      error.message === "plane_connection_failed",
  );
});

for (const baseUrl of [
  "http://plane.example.test",
  "https://user:pass@plane.example.test",
  "https://plane.example.test/path",
  "invalid",
])
  test(
    "anahtar güvensiz/hedefi belirsiz URLye gönderilmez: " + baseUrl,
    async () => {
      await assert.rejects(
        () =>
          readPlane(
            { ...config, baseUrl },
            {
              fetcher: async () => {
                throw new Error("must not call");
              },
            },
          ),
        /invalid_plane_url/,
      );
    },
  );
