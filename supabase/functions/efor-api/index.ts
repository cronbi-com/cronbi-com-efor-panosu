import { createApi } from "../../../src/server/api.ts";
import { createSupabaseClients } from "../../../src/server/repository.ts";
import { supabaseRuntimeKey } from "../../../src/server/environment.ts";
import { importPlane } from "../../../src/ingest/import.ts";
import { resizePlaneTasks } from "../../../src/ingest/sizing.ts";
import { ServiceError } from "../../../src/server/repository.ts";

const required = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing server configuration: ${name}`);
  return value;
};
const clients = createSupabaseClients(
  required("SUPABASE_URL"),
  supabaseRuntimeKey((name) => Deno.env.get(name), "publishable"),
  supabaseRuntimeKey((name) => Deno.env.get(name), "secret"),
);
const employee = required("EFOR_EMPLOYEE_ALIAS").toLowerCase(),
  admin = required("EFOR_ADMIN_ALIAS").toLowerCase();
if (employee === admin) throw new Error("Account aliases must differ");
Deno.serve(
  createApi({
    ...clients,
    resizeTasks:
      Deno.env.get("EFOR_PLANE_WRITE_ENABLED") === "true"
        ? (actor, month, revision, edits, acceptCurrent) =>
            resizePlaneTasks(
              clients.repository,
              {
                baseUrl: required("EFOR_PLANE_BASE_URL"),
                workspace: required("EFOR_PLANE_WORKSPACE"),
                projectId: required("EFOR_PLANE_PROJECT_ID"),
                apiKey: required("EFOR_PLANE_API_KEY"),
              },
              actor,
              month,
              revision,
              edits,
              fetch,
              acceptCurrent,
            )
        : undefined,
    refreshSource: (requestKey) => {
      const baseUrl = Deno.env.get("EFOR_PLANE_BASE_URL"),
        workspace = Deno.env.get("EFOR_PLANE_WORKSPACE"),
        projectId = Deno.env.get("EFOR_PLANE_PROJECT_ID"),
        apiKey = Deno.env.get("EFOR_PLANE_API_KEY");
      if (!baseUrl || !workspace || !projectId || !apiKey)
        throw new ServiceError("source_not_configured", 503);
      return importPlane(
        clients.repository,
        { baseUrl, workspace, projectId, apiKey },
        requestKey,
      );
    },
    aliases: new Map([
      [
        employee,
        { email: required("EFOR_EMPLOYEE_EMAIL"), role: "employee" as const },
      ],
      [admin, { email: required("EFOR_ADMIN_EMAIL"), role: "admin" as const }],
    ]),
    loginSalt: required("EFOR_LOGIN_SALT"),
    ingestSecret: required("EFOR_INGEST_SECRET"),
    allowedOrigin: required("EFOR_ALLOWED_ORIGIN"),
  }),
);
