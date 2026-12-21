import { DomainError } from "../domain/validation.ts";

export interface Repository {
  rpc<T = unknown>(
    name: string,
    parameters: Record<string, unknown>,
  ): Promise<T>;
}
export interface AuthSession {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}
export interface AuthGateway {
  signIn(email: string, password: string): Promise<AuthSession>;
  verify(token: string): Promise<string>;
}
export class ServiceError extends Error {
  readonly status: number;
  constructor(code: string, status = 400) {
    super(code);
    this.status = status;
  }
}
const SQL_CODES = new Set([
  "forbidden",
  "stale_revision",
  "closed_period",
  "not_open_period",
  "closed_effective_period",
  "unknown_command",
  "not_found",
  "import_running",
  "invalid_import_run",
  "idempotency_conflict",
  "invalid_source",
  "invalid_review",
  "month_not_ended",
  "older_open_period",
  "missing_previous_period",
  "migration_not_ready",
  "source_not_ready",
  "calculation_blocked",
  "empty_staff",
  "meeting_not_confirmed",
  "immutable_record",
  "close_not_prepared",
  "sizing_pending",
  "invalid_task_selection",
]);

/** PostgREST ve doğrudan PostgreSQL test taşıyıcısı aynı güvenli hata sözleşmesini kullanır. */
export function databaseError(result: unknown): ServiceError {
  const message =
    typeof result === "object" && result !== null && "message" in result
      ? String(result.message)
      : "";
  if (SQL_CODES.has(message))
    return new ServiceError(message, message === "forbidden" ? 403 : 409);
  const code =
    typeof result === "object" && result !== null && "code" in result
      ? String(result.code)
      : "";
  const known: Record<string, { message: string; status: number }> = {
    "23503": { message: "invalid_reference", status: 409 },
    "23505": { message: "conflicting_record", status: 409 },
    "23514": { message: "invalid_record", status: 400 },
    "22P02": { message: "invalid_body", status: 400 },
    "42501": { message: "forbidden", status: 403 },
  };
  if (known[code])
    return new ServiceError(known[code].message, known[code].status);
  return new ServiceError("database_request_failed", 500);
}

export function createSupabaseClients(
  url: string,
  publishableKey: string,
  serviceKey: string,
  fetcher: typeof fetch = fetch,
): { repository: Repository; auth: AuthGateway } {
  const base = new URL(url);
  if (
    base.protocol !== "https:" &&
    !(
      base.protocol === "http:" &&
      ["127.0.0.1", "localhost", "kong"].includes(base.hostname)
    )
  )
    throw new DomainError("insecure_supabase_url");
  const serverHeaders: Record<string, string> = {
    apikey: serviceKey,
    "Content-Type": "application/json",
  };
  // Yerel legacy service_role JWT ile yeni secret key aynı üst API'yi kullanır.
  if (serviceKey.split(".").length === 3)
    serverHeaders.Authorization = `Bearer ${serviceKey}`;
  return {
    repository: {
      async rpc<T>(
        name: string,
        parameters: Record<string, unknown>,
      ): Promise<T> {
        if (!/^efor_[a-z_]+$/.test(name)) throw new ServiceError("invalid_rpc");
        const response = await fetcher(new URL(`/rest/v1/rpc/${name}`, base), {
          method: "POST",
          headers: serverHeaders,
          body: JSON.stringify(parameters),
          redirect: "error",
        });
        // PostgREST returns 204 with no body for functions returning void.
        if (response.status === 204) return undefined as T;
        const result: unknown = await response.json();
        if (!response.ok) throw databaseError(result);
        return result as T;
      },
    },
    auth: {
      async signIn(email, password) {
        const response = await fetcher(
          new URL("/auth/v1/token?grant_type=password", base),
          {
            method: "POST",
            headers: {
              apikey: publishableKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ email, password }),
            redirect: "error",
          },
        );
        if (!response.ok) throw new ServiceError("invalid_credentials", 401);
        const result = (await response.json()) as AuthSession;
        if (!result.access_token || !result.refresh_token)
          throw new ServiceError("invalid_credentials", 401);
        return {
          access_token: result.access_token,
          refresh_token: result.refresh_token,
          expires_in: result.expires_in,
          token_type: result.token_type,
        };
      },
      async verify(token) {
        const response = await fetcher(new URL("/auth/v1/user", base), {
          headers: { apikey: publishableKey, Authorization: `Bearer ${token}` },
          redirect: "error",
        });
        if (!response.ok) throw new ServiceError("unauthorized", 401);
        const result = (await response.json()) as { id?: unknown };
        if (typeof result.id !== "string")
          throw new ServiceError("unauthorized", 401);
        return result.id;
      },
    },
  };
}
