import type { Repository } from "../server/repository.ts";
import { ServiceError } from "../server/repository.ts";
import { normalizeSnapshot } from "../domain/tasks.ts";
import { readPlane, type PlaneConfiguration, type PlaneRead } from "./plane.ts";

export async function importPlane(
  db: Repository,
  config: PlaneConfiguration,
  requestKey: string,
  reader: (config: PlaneConfiguration) => Promise<PlaneRead> = readPlane,
) {
  const run = await db.rpc<{ id: string; status: string }>(
    "efor_begin_import",
    { request_key: requestKey },
  );
  if (run.status === "success") return { status: "success", replayed: true };
  if (run.status !== "running")
    throw new ServiceError("source_fetch_failed", 502);
  let source: PlaneRead;
  try {
    source = await reader(config);
    normalizeSnapshot(source.snapshot);
  } catch {
    // Only a run owned by this request is marked failed. Preserve the last good source.
    await db.rpc("efor_finish_import", {
      run_id: run.id,
      source_payload: null,
      error_code: "source_fetch_failed",
    });
    throw new ServiceError("source_fetch_failed", 502);
  }
  return db.rpc<{ status: string; revision: string }>("efor_finish_import", {
    run_id: run.id,
    source_payload: source.snapshot,
    error_code: null,
  });
}
