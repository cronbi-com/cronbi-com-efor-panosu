import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import type { Repository } from "../../src/server/repository.ts";
import { databaseError } from "../../src/server/repository.ts";
import { snapshot, item } from "../fixtures/tasks.ts";
import { exampleParameters } from "../fixtures/payment-cases.ts";

export const ADMIN = "11111111-1111-4111-8111-111111111111";
export const EMPLOYEE = "22222222-2222-4222-8222-222222222222";
export interface TestDatabase {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
}
export function repository(db: TestDatabase): Repository {
  return {
    async rpc<T>(
      name: string,
      parameters: Record<string, unknown>,
    ): Promise<T> {
      if (
        !/^efor_[a-z_]+$/.test(name) ||
        Object.keys(parameters).some((key) => !/^\w+$/.test(key))
      )
        throw new Error("Invalid test RPC");
      const entries = Object.entries(parameters);
      try {
        const result = await db.query(
          `select public.${name}(${entries.map(([key], i) => `${key} => $${i + 1}`).join(",")}) as result`,
          entries.map(([, value]) =>
            typeof value === "object" && value !== null
              ? JSON.stringify(value)
              : value,
          ),
        );
        return result.rows[0]!.result as T;
      } catch (error) {
        throw databaseError(error);
      }
    },
  };
}
export async function migrate(db: TestDatabase) {
  for (const file of (
    await readdir(new URL("../../supabase/migrations/", import.meta.url))
  )
    .filter((file) => file.endsWith(".sql"))
    .sort())
    await db.exec(
      await readFile(
        new URL(`../../supabase/migrations/${file}`, import.meta.url),
        "utf8",
      ),
    );
}
export async function memoryDatabase() {
  const db = new PGlite();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key);",
  );
  await migrate(db);
  return db;
}
export async function seed(
  db: TestDatabase,
  admin = ADMIN,
  employee = EMPLOYEE,
) {
  await db.query(
    "insert into auth.users(id) values($1),($2) on conflict do nothing",
    [admin, employee],
  );
  await db.query(
    "insert into efor_private.app_accounts(user_id,app_role) values($1,'admin'),($2,'employee')",
    [admin, employee],
  );
  await db.exec(
    "create or replace function efor_private.current_month() returns text language sql stable set search_path='' as $$select '2027-02'::text$$;",
  );
  // Kapanış hazırlığı da test takviminde gerçekleşir; üretim saati değiştirilmez.
  await db.exec(`create function efor_private.test_closing_clock() returns trigger language plpgsql set search_path='' as $$ begin
    if tg_op='INSERT' or new.request_key is distinct from old.request_key then
      new.started_at := '2027-02-01T00:00:00Z'::timestamptz + (clock_timestamp()-date_trunc('day',clock_timestamp()));
    end if;
    return new;
  end $$;
  create trigger test_closing_clock before insert or update on efor_private.close_preparations for each row execute function efor_private.test_closing_clock();`);
  await db.exec(
    "begin; insert into efor_private.final_snapshots(month,payload) values('2026-11','{\"ay\":\"2026-11\",\"format\":\"v1\"}'); insert into efor_private.periods(month,status,format) values('2026-11','closed','v1');commit;",
  );
  await db.exec(
    "insert into efor_private.periods(month) values('2026-12'),('2027-01');insert into efor_private.staff(member_id,display_name,active_from) values('person-a','Synthetic A','2026-12'),('person-b','Synthetic B','2026-12');",
  );
  await db.query(
    "insert into efor_private.parameter_versions(scope,effective_month,revision,\"values\") values('default','2026-12',1,$1),('rules','2026-12',1,$2)",
    [
      JSON.stringify({
        hourlyRate: exampleParameters.hourlyRate,
        fixedFee: exampleParameters.fixedFee,
        fixedFeeMode: exampleParameters.fixedFeeMode,
        vatPercent: exampleParameters.vatPercent,
      }),
      JSON.stringify({
        targetHours: "200",
        lowerTolerancePercent: "10",
        upperTolerancePercent: "10",
      }),
    ],
  );
  await db.exec(
    "update efor_private.runtime_state set migration_ready=true where singleton",
  );
  const rpc = repository(db);
  const requestKey = crypto.randomUUID();
  const initial = await rpc.rpc<{ revision: string }>("efor_state", {
    actor: admin,
  });
  await rpc.rpc("efor_begin_close", {
    actor: admin,
    expected_revision: initial.revision,
    target_month: "2026-12",
    request_key: requestKey,
  });
  const run = await rpc.rpc<{ id: string }>("efor_begin_import", {
    request_key: requestKey,
  });
  await rpc.rpc("efor_finish_import", {
    run_id: run.id,
    source_payload: snapshot(item("1")),
    error_code: null,
  });
  await rpc.rpc("efor_complete_close", {
    actor: admin,
    target_month: "2026-12",
    request_key: requestKey,
  });
  return rpc;
}
