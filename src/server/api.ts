import {
  DomainError,
  record,
  requireText,
  validateMonth,
} from "../domain/validation.ts";
import { normalizeSnapshot } from "../domain/tasks.ts";
import { computeReview, boardResponse } from "./calculation.ts";
import type { ComputedReview } from "./calculation.ts";
import type { StoredState } from "./state.ts";
import type { Repository, AuthGateway } from "./repository.ts";
import { ServiceError } from "./repository.ts";
import { describeSettingPreview } from "./settings.ts";
import type { SettingPreview } from "./settings.ts";
import { uuid, revision, validateCommand } from "./commands.ts";

export interface ApiOptions {
  repository: Repository;
  auth: AuthGateway;
  aliases: ReadonlyMap<string, { email: string; role: "employee" | "admin" }>;
  loginSalt: string;
  ingestSecret: string;
  allowedOrigin: string;
  refreshSource?: (requestKey: string) => Promise<unknown>;
}
async function sha(value: string): Promise<string> {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  ]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
async function secretMatches(
  provided: string,
  expected: string,
): Promise<boolean> {
  const [a, b] = await Promise.all([sha(provided), sha(expected)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++)
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
async function readBody(
  request: Request,
  maxBytes: number,
): Promise<Record<string, unknown>> {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .split(";", 1)[0]
      ?.trim()
      .match(/^application\/json$/)
  )
    throw new ServiceError("json_required", 415);
  if (Number(request.headers.get("content-length") ?? "0") > maxBytes)
    throw new ServiceError("payload_too_large", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new ServiceError("invalid_body");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new ServiceError("payload_too_large", 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return record(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
    );
  } catch {
    throw new ServiceError("invalid_body");
  }
}
export function createApi(
  options: ApiOptions,
): (request: Request) => Promise<Response> {
  if (
    options.loginSalt.length < 32 ||
    options.ingestSecret.length < 32 ||
    options.aliases.size !== 2
  )
    throw new DomainError("invalid_server_configuration");
  const logins = new Map<
    string,
    { alias: string; email: string; role: "employee" | "admin" }
  >();
  for (const [configuredAlias, account] of options.aliases) {
    const alias = configuredAlias.trim().toLowerCase();
    const email = account.email.trim().toLowerCase();
    if (!alias || alias.length > 100 || !email || email.length > 254)
      throw new DomainError("invalid_server_configuration");
    const identity = { alias, email, role: account.role };
    for (const identifier of new Set([alias, email])) {
      if (logins.has(identifier))
        throw new DomainError("invalid_server_configuration");
      logins.set(identifier, identity);
    }
  }
  const { repository: db, auth } = options;
  return async (request) => {
    const origin = request.headers.get("origin");
    const headers: Record<string, string> = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
    };
    if (origin === options.allowedOrigin) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Allow-Headers"] = "authorization, content-type";
      headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    }
    const respond = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers });
    try {
      if (origin && origin !== options.allowedOrigin)
        throw new ServiceError("origin_denied", 403);
      if (request.method === "OPTIONS")
        return new Response(null, { status: 204, headers });
      if (request.method !== "POST")
        throw new ServiceError("method_not_allowed", 405);
      const route = new URL(request.url).pathname.split("/").at(-1);
      const body = await readBody(
        request,
        route?.startsWith("ingest-") ? 10 * 1024 * 1024 : 64 * 1024,
      );
      if (route === "login") {
        if (
          typeof body.username !== "string" ||
          typeof body.password !== "string" ||
          body.username.length > 254 ||
          body.password.length > 1024
        )
          throw new ServiceError("invalid_credentials", 401);
        const identifier = body.username.trim().toLowerCase();
        const entry = logins.get(identifier);
        // Both accepted forms consume the same account bucket.
        const alias = entry?.alias ?? identifier;
        const global = await db.rpc<boolean>("efor_login_limit", {
          bucket_key: await sha(`${options.loginSalt}:all`),
        });
        const local = await db.rpc<boolean>("efor_login_limit", {
          bucket_key: await sha(`${options.loginSalt}:alias:${alias}`),
        });
        if (!global || !local)
          throw new ServiceError("login_temporarily_unavailable", 429);
        try {
          const session = await auth.signIn(
            entry?.email ?? "unknown-user@invalid.example",
            body.password,
          );
          const actor = await auth.verify(session.access_token);
          const account = await db.rpc<{ role: string }>("efor_account", {
            actor,
          });
          if (!entry || account.role !== entry.role)
            throw new ServiceError("invalid_credentials", 401);
          return respond({ ...session, role: account.role });
        } catch {
          throw new ServiceError("invalid_credentials", 401);
        }
      }
      if (route?.startsWith("ingest-")) {
        if (
          origin ||
          !(await secretMatches(
            request.headers.get("x-efor-ingest-key") ?? "",
            options.ingestSecret,
          ))
        )
          throw new ServiceError("forbidden", 403);
        if (route === "ingest-refresh") {
          if (!options.refreshSource)
            throw new ServiceError("source_not_configured", 503);
          return respond(await options.refreshSource(uuid(body.requestKey)));
        }
        if (route === "ingest-begin")
          return respond(
            await db.rpc("efor_begin_import", {
              request_key: uuid(body.requestKey),
            }),
          );
        if (route === "ingest-finish") {
          const runId = uuid(body.runId);
          if (body.errorCode !== undefined) {
            if (
              typeof body.errorCode !== "string" ||
              ![
                "source_fetch_failed",
                "invalid_source",
                "interrupted",
              ].includes(body.errorCode)
            )
              throw new DomainError("invalid_source_error");
            return respond(
              await db.rpc("efor_finish_import", {
                run_id: runId,
                source_payload: null,
                error_code: body.errorCode,
              }),
            );
          }
          try {
            normalizeSnapshot(body.source);
          } catch {
            await db.rpc("efor_finish_import", {
              run_id: runId,
              source_payload: null,
              error_code: "invalid_source",
            });
            throw new ServiceError("invalid_source", 400);
          }
          return respond(
            await db.rpc("efor_finish_import", {
              run_id: runId,
              source_payload: body.source,
              error_code: null,
            }),
          );
        }
        throw new ServiceError("not_found", 404);
      }
      const authorization = request.headers.get("authorization") ?? "";
      const token = /^Bearer ([^\s]{1,8192})$/i.exec(authorization)?.[1];
      if (!token) throw new ServiceError("unauthorized", 401);
      const actor = await auth.verify(token);
      const account = await db.rpc<{ role: string }>("efor_account", { actor });
      if (route === "session") {
        const state = await db.rpc<StoredState>("efor_state", {
          actor,
          admin_only: false,
        });
        return respond({
          role: account.role,
          revision: state.revision,
          currentMonth: state.currentMonth,
          periods: state.periods,
          sourceStatus: state.sourceStatus,
          sourceSyncedAt: state.sourceSyncedAt,
        });
      }
      if (route === "board") {
        const month = validateMonth(body.month);
        const state = await db.rpc<StoredState>("efor_state", {
          actor,
          admin_only: false,
        });
        const period = state.periods.find((period) => period.month === month);
        if (!period) throw new ServiceError("not_found", 404);
        if (period.status === "closed") {
          const payload = await db.rpc<
            ComputedReview & { format?: string; legacy?: unknown }
          >("efor_final", {
            actor,
            target_month: month,
          });
          if (!payload) throw new ServiceError("snapshot_missing", 409);
          return respond(
            period.format === "v1"
              ? {
                  month,
                  phase: "final",
                  format: "v1",
                  legacy:
                    payload.format === "v1" && payload.legacy
                      ? payload.legacy
                      : payload,
                }
              : boardResponse(payload, "final"),
          );
        }
        return respond({
          ...boardResponse(
            computeReview(state, month),
            month >= state.currentMonth ? "ongoing" : "review",
          ),
          sourceStatus: state.sourceStatus,
        });
      }
      if (account.role !== "admin") throw new ServiceError("forbidden", 403);
      switch (route) {
        case "refresh-source":
          if (!options.refreshSource)
            throw new ServiceError("source_not_configured", 503);
          return respond(await options.refreshSource(uuid(body.requestKey)));
        case "admin-state":
          return respond(
            await db.rpc("efor_state", { actor, admin_only: true }),
          );
        case "audit":
          return respond(await db.rpc("efor_audit", { actor }));
        case "preview-command":
        case "command": {
          const expected = revision(body.revision);
          const command = validateCommand(body.command);
          const preview = await db.rpc<SettingPreview>("efor_preview_command", {
            actor,
            expected_revision: expected,
            command,
          });
          const described = describeSettingPreview(preview, command);
          if (route === "preview-command") return respond(described);
          return respond(
            await db.rpc("efor_admin_command", {
              actor,
              expected_revision: expected,
              command,
            }),
          );
        }
        case "review": {
          const month = validateMonth(body.month);
          const state = await db.rpc<StoredState>("efor_state", {
            actor,
            admin_only: true,
          });
          if (revision(body.revision) !== state.revision)
            throw new ServiceError("stale_revision", 409);
          const payload = computeReview(state, month);
          return respond(
            await db.rpc("efor_save_review", {
              actor,
              expected_revision: state.revision,
              target_month: month,
              computed_payload: payload,
            }),
          );
        }
        case "finalize":
          return respond(
            await db.rpc("efor_finalize", {
              actor,
              review_id: uuid(body.reviewId),
              expected_revision: revision(body.revision),
              request_key: uuid(body.requestKey),
              meeting_confirmed: body.meetingConfirmed === true,
            }),
          );
        default:
          throw new ServiceError("not_found", 404);
      }
    } catch (error) {
      if (error instanceof ServiceError)
        return respond({ error: error.message }, error.status);
      if (error instanceof DomainError)
        return respond({ error: error.code }, 400);
      return respond({ error: "request_failed" }, 500);
    }
  };
}
