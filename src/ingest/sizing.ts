import { record } from "../domain/validation.ts";
import type { Repository } from "../server/repository.ts";
import { ServiceError } from "../server/repository.ts";
import type { SizingOperation, StoredState } from "../server/state.ts";
import type { PlaneConfiguration } from "./plane.ts";

export interface SizeEdit {
  requestKey: string;
  taskKey: string;
  size: "S" | "M" | "L";
  expectedLabels: string[];
}
const sizes = new Set([
  "S",
  "M",
  "L",
  "XS",
  "SM",
  "MD",
  "LG",
  "XL",
  "XXL",
  "T1",
  "T2",
  "T3",
  "T4",
  "T5",
]);
const sorted = (ids: readonly string[]) => [...new Set(ids)].sort();
const equal = (a: readonly string[], b: readonly string[]) =>
  JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
function ids(input: unknown): string[] {
  if (!Array.isArray(input))
    throw new ServiceError("plane_invalid_labels", 502);
  return sorted(
    input.map((v) => {
      const id = typeof v === "string" ? v : record(v).id;
      if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id))
        throw new ServiceError("plane_invalid_labels", 502);
      return id;
    }),
  );
}

/** Yalnız sunucuda çağrılır. Belirsiz PATCH otomatik tekrarlanmaz. */
export async function resizePlaneTasks(
  db: Repository,
  config: PlaneConfiguration,
  actor: string,
  month: string,
  revision: string,
  edits: readonly SizeEdit[],
  fetcher: typeof fetch = fetch,
  acceptCurrent = false,
) {
  const base = new URL(config.baseUrl);
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== "/" ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(config.workspace) ||
    !/^[a-f0-9-]{36}$/i.test(config.projectId) ||
    !config.apiKey
  )
    throw new ServiceError("source_not_configured", 503);
  const root = new URL(
    `/api/v1/workspaces/${config.workspace}/projects/${config.projectId}/`,
    base,
  );
  const headers = {
    "X-API-Key": config.apiKey,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  async function read(path: string) {
    const response = await fetcher(new URL(path, root), {
      headers,
      signal: AbortSignal.timeout(30000),
      redirect: "error",
    });
    if (!response.ok)
      throw new ServiceError(
        response.status === 403 ? "plane_write_forbidden" : "plane_read_failed",
        response.status === 403 ? 403 : 502,
      );
    const text = await response.text();
    if (text.length > 2 * 1024 * 1024)
      throw new ServiceError("plane_invalid_labels", 502);
    return JSON.parse(text) as unknown;
  }
  const catalogue: { id: string; name: string }[] = [];
  let cursor = "",
    pages = 0;
  const cursors = new Set<string>();
  do {
    if (++pages > 50 || cursors.has(cursor))
      throw new ServiceError("plane_invalid_labels", 502);
    cursors.add(cursor);
    const raw = await read(
      `labels/?per_page=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    const data = Array.isArray(raw) ? raw : record(raw).results;
    if (!Array.isArray(data))
      throw new ServiceError("plane_invalid_labels", 502);
    for (const value of data) {
      const label = record(value);
      if (typeof label.id !== "string" || typeof label.name !== "string")
        throw new ServiceError("plane_invalid_labels", 502);
      catalogue.push({ id: label.id, name: label.name.trim().toUpperCase() });
    }
    if (Array.isArray(raw) || record(raw).next_page_results !== true) break;
    cursor = String(record(raw).next_cursor ?? "");
    if (!cursor) throw new ServiceError("plane_invalid_labels", 502);
  } while (true);
  const catalogueById = new Map(catalogue.map((l) => [l.id, l.name]));
  for (const edit of edits) {
    const [projectId, taskId] = JSON.parse(edit.taskKey) as string[];
    if (
      projectId !== config.projectId ||
      !taskId ||
      !/^[a-f0-9-]{36}$/i.test(taskId)
    )
      throw new ServiceError("invalid_task_selection");
    const matches = catalogue.filter((l) => l.name === edit.size);
    if (matches.length !== 1)
      throw new ServiceError("size_label_not_found", 409);
    const path = `work-items/${taskId}/`;
    const current = record(await read(path));
    if (current.id !== taskId) throw new ServiceError("invalid_task_selection");
    const currentLabels = ids(current.labels);
    if (currentLabels.some((id) => !catalogueById.has(id)))
      throw new ServiceError("plane_invalid_labels", 502);
    const targetLabels = sorted([
      ...currentLabels.filter((id) => !sizes.has(catalogueById.get(id)!)),
      matches[0]!.id,
    ]);
    const operation = await db.rpc<SizingOperation & { created: boolean }>(
      "efor_size_begin",
      {
        actor,
        expected_revision: revision,
        target_month: month,
        request_key: edit.requestKey,
        task_key: edit.taskKey,
        target_size: edit.size,
        expected_labels: sorted(edit.expectedLabels),
        target_labels: targetLabels,
      },
    );
    const finish = (status: "uncertain" | "verified" | "failed") =>
      db.rpc("efor_size_finish", {
        actor,
        request_key: edit.requestKey,
        result_status: status,
      });
    if (acceptCurrent && operation.created) {
      await finish("failed");
      throw new ServiceError("invalid_task_selection");
    }
    if (operation.status === "failed")
      throw new ServiceError("plane_task_changed", 409);
    if (operation.status !== "verified") {
      if (!operation.created) {
        if (equal(currentLabels, operation.target_labels))
          await finish("verified");
        else if (
          acceptCurrent &&
          Date.now() - Date.parse(operation.started_at) >= 180000
        )
          await finish("failed");
        else throw new ServiceError("plane_write_uncertain", 409);
      } else {
        if (!equal(currentLabels, edit.expectedLabels)) {
          await finish("failed");
          throw new ServiceError("plane_task_changed", 409);
        }
        let attempted = false;
        try {
          const before = record(await read(path));
          if (!equal(ids(before.labels), currentLabels))
            throw new ServiceError("plane_task_changed", 409);
          if (!equal(currentLabels, operation.target_labels)) {
            attempted = true;
            const response = await fetcher(new URL(path, root), {
              method: "PATCH",
              headers,
              body: JSON.stringify({ labels: operation.target_labels }),
              signal: AbortSignal.timeout(30000),
              redirect: "error",
            });
            await response.body?.cancel();
            if (!response.ok) {
              if (response.status >= 400 && response.status < 500)
                attempted = false;
              throw new ServiceError(
                response.status === 403
                  ? "plane_write_forbidden"
                  : "plane_write_failed",
                response.status === 403 ? 403 : 502,
              );
            }
          }
          const after = record(await read(path));
          if (!equal(ids(after.labels), operation.target_labels))
            throw new ServiceError("plane_task_changed", 409);
          await finish("verified");
        } catch (error) {
          await finish(attempted ? "uncertain" : "failed");
          if (attempted) throw new ServiceError("plane_write_uncertain", 409);
          if (error instanceof ServiceError) throw error;
          throw new ServiceError("plane_write_failed", 502);
        }
      }
    }
    revision = (
      await db.rpc<StoredState>("efor_state", { actor, admin_only: true })
    ).revision;
  }
}
