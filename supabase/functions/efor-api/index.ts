import { createApi } from "../../../src/server/api.ts";
import { createSupabaseClients } from "../../../src/server/repository.ts";
import { supabaseRuntimeKey } from "../../../src/server/environment.ts";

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
