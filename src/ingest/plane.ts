import { normalizeSnapshot } from "../domain/tasks.ts";
import { DomainError, record, requireText } from "../domain/validation.ts";

export interface PlaneConfiguration {
  baseUrl: string;
  workspace: string;
  projectId: string;
  apiKey: string;
}
export interface PlaneSnapshot {
  projectId: string;
  codePrefix: string;
  states: Record<string, { name: string; group: string }>;
  labels: Record<string, string>;
  members: string[];
  items: unknown[];
}
export interface PlaneRead {
  snapshot: PlaneSnapshot;
  people: { memberId: string; displayName: string }[];
  fetchedAt: string;
}
export class PlaneReadError extends Error {}

export async function readPlane(
  config: PlaneConfiguration,
  options: {
    fetcher?: typeof fetch;
    pause?: (ms: number) => Promise<void>;
    now?: () => Date;
  } = {},
): Promise<PlaneRead> {
  let base: URL;
  try {
    base = new URL(config.baseUrl);
  } catch {
    throw new PlaneReadError("invalid_plane_url");
  }
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== "/"
  )
    throw new PlaneReadError("invalid_plane_url");
  if (
    !/^[a-zA-Z0-9_-]{1,100}$/.test(config.workspace) ||
    !/^[a-f0-9-]{36}$/i.test(config.projectId) ||
    !config.apiKey.trim()
  )
    throw new PlaneReadError("invalid_plane_configuration");
  const deadline = AbortSignal.timeout(90000);
  const fetcher = options.fetcher ?? fetch;
  const pause =
    options.pause ??
    ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const root = new URL(
    `/api/v1/workspaces/${encodeURIComponent(config.workspace)}/`,
    base,
  );
  async function request(
    path: string,
    query: Record<string, string> = {},
  ): Promise<unknown> {
    const url = new URL(path, root);
    for (const [key, value] of Object.entries(query))
      url.searchParams.set(key, value);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetcher(url, {
          headers: { "X-API-Key": config.apiKey, Accept: "application/json" },
          redirect: "error",
          signal: AbortSignal.any([deadline, AbortSignal.timeout(30000)]),
        });
        if (
          (response.status === 429 || response.status >= 500) &&
          attempt < 2
        ) {
          const seconds = Number(response.headers.get("retry-after"));
          await response.body?.cancel();
          await pause(
            Number.isFinite(seconds) && seconds > 0
              ? Math.min(seconds, 30) * 1000
              : 500 * (attempt + 1),
          );
          continue;
        }
        if (!response.ok)
          throw new PlaneReadError(`plane_http_${response.status}`);
        const reader = response.body?.getReader();
        if (!reader) throw new PlaneReadError("plane_invalid_json");
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > 10 * 1024 * 1024) {
            await reader.cancel();
            throw new PlaneReadError("plane_page_too_large");
          }
          chunks.push(value);
        }
        const buffer = new Uint8Array(bytes);
        let offset = 0;
        for (const chunk of chunks) {
          buffer.set(chunk, offset);
          offset += chunk.length;
        }
        const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
        try {
          return JSON.parse(text);
        } catch {
          throw new PlaneReadError("plane_invalid_json");
        }
      } catch (error) {
        if (error instanceof PlaneReadError) throw error;
        if (attempt === 2 || deadline.aborted)
          throw new PlaneReadError("plane_connection_failed");
        await pause(500 * (attempt + 1));
      }
    }
    throw new PlaneReadError("plane_connection_failed");
  }
  async function list(path: string, workItems = false): Promise<unknown[]> {
    let cursor = workItems ? "100:0:0" : "";
    const seenCursors = new Set<string>();
    const byId = new Map<string, unknown>();
    let expected: number | undefined;
    let totalBytes = 0;
    for (let page = 0; page < 10000; page++) {
      if (seenCursors.has(cursor))
        throw new PlaneReadError("plane_cursor_repeated");
      seenCursors.add(cursor);
      const data = await request(path, {
        per_page: "100",
        ...(cursor ? { cursor } : {}),
        ...(workItems
          ? {
              expand: "labels",
              fields:
                "id,sequence_id,name,state,assignees,labels,start_date,target_date,completed_at,parent",
            }
          : {}),
      });
      const envelope = Array.isArray(data) ? null : record(data);
      const rows = envelope ? envelope.results : data;
      if (!Array.isArray(rows) || (workItems && !envelope))
        throw new PlaneReadError("plane_invalid_list");
      if (envelope && Object.hasOwn(envelope, "total_count")) {
        const count = envelope.total_count;
        if (
          !Number.isSafeInteger(count) ||
          (count as number) < 0 ||
          (expected !== undefined && expected !== count)
        )
          throw new PlaneReadError("plane_count_changed");
        expected = count as number;
      } else if (workItems) throw new PlaneReadError("plane_count_missing");
      for (const value of rows) {
        const row = record(value),
          id = requireText(row.id);
        if (byId.has(id)) throw new PlaneReadError("plane_duplicate_id");
        totalBytes += new TextEncoder().encode(JSON.stringify(row)).byteLength;
        if (totalBytes > 9 * 1024 * 1024)
          throw new PlaneReadError("plane_snapshot_too_large");
        byId.set(id, row);
      }
      if (!envelope || envelope.next_page_results === false) {
        if (expected !== undefined && expected !== byId.size)
          throw new PlaneReadError("plane_incomplete_read");
        return [...byId.values()];
      }
      if (
        envelope.next_page_results !== true ||
        !rows.length ||
        typeof envelope.next_cursor !== "string" ||
        !envelope.next_cursor ||
        envelope.next_cursor.length > 256
      )
        throw new PlaneReadError("plane_cursor_missing");
      cursor = envelope.next_cursor;
    }
    throw new PlaneReadError("plane_page_limit");
  }
  try {
    const projectPath = `projects/${config.projectId}`;
    const results = await Promise.allSettled([
      request(`${projectPath}/`),
      list("members/"),
      list(`${projectPath}/states/`),
      list(`${projectPath}/labels/`),
    ]);
    for (const result of results)
      if (result.status === "rejected") throw result.reason;
    const [projectValue, memberValues, stateValues, labelValues] = results.map(
      (result) => (result as PromiseFulfilledResult<unknown>).value,
    );
    const project = record(projectValue);
    if (project.id !== config.projectId)
      throw new PlaneReadError("plane_project_mismatch");
    const codePrefix = requireText(project.identifier);
    if (!/^[A-Z][A-Z0-9_-]{0,29}$/.test(codePrefix))
      throw new PlaneReadError("plane_invalid_identifier");
    const states: PlaneSnapshot["states"] = Object.create(null),
      labels: PlaneSnapshot["labels"] = Object.create(null);
    for (const value of stateValues as unknown[]) {
      const row = record(value);
      states[requireText(row.id)] = {
        name: requireText(row.name),
        group: requireText(row.group),
      };
    }
    for (const value of labelValues as unknown[]) {
      const row = record(value);
      labels[requireText(row.id)] = requireText(row.name);
    }
    const people = (memberValues as unknown[]).map((value) => {
      const row = record(value);
      const names = [row.first_name, row.last_name]
        .filter((name) => typeof name === "string" && name.trim())
        .join(" ")
        .trim();
      return {
        memberId: requireText(row.id),
        displayName: names || requireText(row.display_name),
      };
    });
    const snapshot: PlaneSnapshot = {
      projectId: config.projectId,
      codePrefix,
      states,
      labels,
      members: people.map((person) => person.memberId),
      items: await list(`${projectPath}/work-items/`, true),
    };
    normalizeSnapshot(snapshot);
    if (
      new TextEncoder().encode(JSON.stringify(snapshot)).byteLength >
      9 * 1024 * 1024
    )
      throw new PlaneReadError("plane_snapshot_too_large");
    return {
      snapshot,
      people,
      fetchedAt: (options.now?.() ?? new Date()).toISOString(),
    };
  } catch (error) {
    if (error instanceof PlaneReadError) throw error;
    if (error instanceof DomainError)
      throw new PlaneReadError(`plane_shape_${error.code}`);
    throw new PlaneReadError("plane_invalid_source");
  }
}
