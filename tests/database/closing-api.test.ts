import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryDatabase, seed, ADMIN, EMPLOYEE } from "./support.ts";
import { createApi } from "../../src/server/api.ts";
import { importPlane } from "../../src/ingest/import.ts";
import { resizePlaneTasks } from "../../src/ingest/sizing.ts";
import { snapshot, item } from "../fixtures/tasks.ts";
import {
  createSupabaseClients,
  ServiceError,
} from "../../src/server/repository.ts";
import type { StoredState } from "../../src/server/state.ts";
import type { ComputedReview } from "../../src/server/calculation.ts";

const project = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  task = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const old = "11111111-1111-4111-8111-111111111111",
  medium = "22222222-2222-4222-8222-222222222222",
  automatic = "33333333-3333-4333-8333-333333333333";
const taskKey = JSON.stringify([project, task]);
async function fixture(writeEnabled = true, includeUnassigned = false) {
  const db = await memoryDatabase(),
    database = await seed(db);
  // Gerçek PostgREST gibi void RPC'leri gövdesiz 204 olarak taşı.
  const rpc = createSupabaseClients(
    "http://localhost",
    "public",
    "private",
    async (input, init) => {
      const request = new Request(input, init);
      const name = new URL(request.url).pathname.split("/").at(-1)!;
      try {
        const result = await database.rpc(name, await request.json());
        return [
          "efor_begin_close",
          "efor_complete_close",
          "efor_size_finish",
        ].includes(name)
          ? new Response(null, { status: 204 })
          : Response.json(result ?? null);
      } catch (error) {
        if (error instanceof ServiceError)
          return Response.json(
            { message: error.message },
            { status: error.status },
          );
        throw error;
      }
    },
  ).repository;
  const config = {
    baseUrl: "https://plane.example.test",
    workspace: "fixture",
    projectId: project,
    apiKey: "isolated-test-only",
  };
  let labels = [old, automatic],
    patches = 0;
  const source = () => {
    const base = snapshot(item(task, { labels }));
    return {
      ...base,
      members: [...base.members],
      items: [
        ...base.items,
        ...(includeUnassigned
          ? [
              item("cccccccc-cccc-4ccc-8ccc-cccccccccccc", {
                labels: [],
                assignees: [],
              }),
            ]
          : []),
      ],
      projectId: project,
      labels: { [old]: "LG", [medium]: "M", [automatic]: "otomasyon" },
    };
  };
  const refreshSource = (key: string) =>
    importPlane(rpc, config, key, async () => ({
      snapshot: source(),
      people: [],
      fetchedAt: new Date().toISOString(),
    }));
  await refreshSource(crypto.randomUUID());
  const fetcher: typeof fetch = async (input, init) => {
    const req = new Request(input, init),
      url = new URL(req.url);
    assert.equal(url.origin, config.baseUrl);
    if (url.pathname.endsWith("/labels/"))
      return Response.json(
        Object.entries(source().labels).map(([id, name]) => ({ id, name })),
      );
    assert.ok(url.pathname.endsWith(`/work-items/${task}/`));
    if (req.method === "PATCH") {
      labels = (await req.json()).labels;
      patches++;
    }
    return Response.json({ id: task, labels: labels.map((id) => ({ id })) });
  };
  const api = createApi({
    repository: rpc,
    auth: {
      async verify(token) {
        if (token === "admin") return ADMIN;
        if (token === "employee") return EMPLOYEE;
        throw new ServiceError("unauthorized", 401);
      },
      async signIn() {
        throw new Error("Login is not part of this fixture");
      },
    },
    loginSalt: "s".repeat(40),
    ingestSecret: "i".repeat(40),
    allowedOrigin: "http://localhost",
    aliases: new Map([
      ["admin", { email: "admin@example.test", role: "admin" }],
      ["employee", { email: "employee@example.test", role: "employee" }],
    ]),
    refreshSource,
    resizeTasks: writeEnabled
      ? (actor, month, revision, edits, acceptCurrent) =>
          resizePlaneTasks(
            rpc,
            config,
            actor,
            month,
            revision,
            edits,
            fetcher,
            acceptCurrent,
          )
      : undefined,
  });
  async function request(route: string, body: unknown = {}, token = "admin") {
    return api(
      new Request(`http://localhost/${route}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      }),
    );
  }
  const state = async () =>
    (await (await request("admin-state")).json()) as StoredState;
  return {
    db,
    rpc,
    request,
    state,
    patches: () => patches,
    labels: () => labels,
  };
}
test("gerçek API + SQL + sahte Plane ile hazırlık, boylandırma, otomatik eşitleme ve kesinleştirme", async () => {
  const f = await fixture(true, true);
  try {
    let s = await f.state();
    const archived = await f.rpc.rpc("efor_final", {
      actor: ADMIN,
      target_month: "2026-11",
    });
    assert.equal(s.planeSizingEnabled, true);
    let response = await f.request("prepare-close", {
      month: "2026-12",
      revision: s.revision,
      requestKey: crypto.randomUUID(),
    });
    assert.equal(response.status, 200);
    s = await response.json();
    response = await f.request("size-tasks", {
      month: "2026-12",
      revision: s.revision,
      edits: [
        {
          requestKey: crypto.randomUUID(),
          taskKey,
          size: "M",
          expectedLabels: [old, automatic].sort(),
        },
      ],
    });
    assert.equal(response.status, 200, await response.clone().text());
    s = await response.json();
    assert.deepEqual(f.labels(), [medium, automatic].sort());
    assert.equal(f.patches(), 1);
    assert.equal(s.closePreparations?.[0]?.sourceRunId, s.sourceRunId);
    response = await f.request("review", {
      month: "2026-12",
      revision: s.revision,
    });
    assert.equal(response.status, 200);
    const review = (await response.json()) as {
      reviewId: string;
      revision: string;
      payload: ComputedReview;
    };
    assert.deepEqual(review.payload.blockers, []);
    assert.equal(
      review.payload.people.find((p) => p.memberId === "person-a")!.invoice
        .hoursUnits,
      "600",
    );
    const final = {
      reviewId: review.reviewId,
      revision: review.revision,
      requestKey: crypto.randomUUID(),
      meetingConfirmed: true,
    };
    assert.equal((await f.request("finalize", final)).status, 200);
    assert.equal(
      (await (await f.request("finalize", final)).json()).replayed,
      true,
    );
    assert.deepEqual(
      await f.rpc.rpc("efor_final", { actor: ADMIN, target_month: "2026-11" }),
      archived,
    );
    assert.ok((await f.state()).paidTaskKeys.includes(taskKey));
  } finally {
    await f.db.close();
  }
});
test("çalışan kapanış/dışlama/boylandırma uçlarına erişemez; Plane isteği oluşmaz", async () => {
  const f = await fixture();
  try {
    for (const route of [
      "prepare-close",
      "task-exclusions",
      "size-tasks",
      "review",
      "finalize",
    ])
      assert.equal(
        (await f.request(route, { actor: ADMIN, role: "admin" }, "employee"))
          .status,
        403,
      );
    assert.equal(f.patches(), 0);
  } finally {
    await f.db.close();
  }
});
test("yazma varsayılan olarak kapalıdır; onaysız özellik Plane'e istek göndermez", async () => {
  const f = await fixture(false);
  try {
    assert.equal((await f.state()).planeSizingEnabled, false);
    assert.equal((await f.request("size-tasks", {})).status, 503);
    assert.equal(f.patches(), 0);
  } finally {
    await f.db.close();
  }
});
