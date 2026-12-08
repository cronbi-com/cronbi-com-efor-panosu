import { legacyImportPlan } from "./legacy.ts";
import { DomainError, requireText } from "../domain/validation.ts";
import { validateCommand } from "../server/commands.ts";
import type { PaymentParameters } from "../domain/types.ts";

export interface BootstrapPerson {
  memberId: string;
  displayName: string;
  excluded: boolean;
}
export function bootstrapSql(
  archive: unknown,
  source: unknown,
  people: BootstrapPerson[],
  fees?: Pick<
    PaymentParameters,
    "hourlyRate" | "fixedFee" | "fixedFeeMode" | "vatPercent"
  >,
) {
  const plan = legacyImportPlan(archive, source);
  if (
    !people.length ||
    new Set(people.map((p) => p.memberId)).size !== people.length
  )
    throw new DomainError("invalid_bootstrap_staff");
  for (const person of people) {
    requireText(person.memberId);
    requireText(person.displayName);
    if (typeof person.excluded !== "boolean")
      throw new DomainError("invalid_bootstrap_staff");
  }
  for (const id of Object.keys(plan.payload.legacy.kisiler))
    if (!people.some((p) => p.memberId === id))
      throw new DomainError("legacy_member_missing");
  if (fees)
    validateCommand({
      type: "save_parameter",
      scope: "default",
      effectiveMonth: "2026-12",
      values: fees,
    });
  const data = {
    payload: plan.payload,
    paidTaskKeys: plan.paidTaskKeys,
    people,
    fees: fees ?? null,
  };
  // JSON is encoded to keep both SQL quoting and task text out of executable statements.
  const encoded = Buffer.from(JSON.stringify(data), "utf8").toString("base64");
  return `-- Private migration data. Never commit or publish this file.\nbegin;\ndo $bootstrap$\ndeclare data jsonb := convert_from(decode('${encoded}','base64'),'UTF8')::jsonb; row jsonb; existing jsonb;\nbegin\n  perform 1 from efor_private.runtime_state where singleton for update;\n  select payload into existing from efor_private.final_snapshots where month='2026-11';\n  if existing is not null then\n    if existing is distinct from data->'payload' or\n      (select coalesce(jsonb_agg(task_key order by task_key),'[]'::jsonb) from efor_private.paid_tasks where month='2026-11') is distinct from data->'paidTaskKeys' then\n      raise exception 'bootstrap_conflict';\n    end if;\n    return;\n  end if;\n  if exists(select 1 from efor_private.periods) or exists(select 1 from efor_private.staff)\n    or exists(select 1 from efor_private.parameter_versions) or exists(select 1 from efor_private.final_snapshots)\n    or exists(select 1 from efor_private.paid_tasks) or exists(select 1 from efor_private.titles)\n    or exists(select 1 from efor_private.source_runs)\n    or (select migration_ready from efor_private.runtime_state where singleton) then\n    raise exception 'bootstrap_requires_empty_application';\n  end if;\n  insert into efor_private.final_snapshots(month,payload) values('2026-11',data->'payload');\n  insert into efor_private.periods(month,status,format) values('2026-11','closed','v1'),('2026-12','open','v2');\n  insert into efor_private.paid_tasks(task_key,month) select value,'2026-11' from jsonb_array_elements_text(data->'paidTaskKeys');\n  for row in select value from jsonb_array_elements(data->'people') loop\n    insert into efor_private.staff(member_id,display_name,active_from,excluded) values(row->>'memberId',row->>'displayName','2026-12',(row->>'excluded')::boolean);\n  end loop;\n  insert into efor_private.parameter_versions(scope,scope_ref,effective_month,revision,"values")\n    values('rules','','2026-12',1,'{"targetHours":"200","lowerTolerancePercent":"10","upperTolerancePercent":"10"}'::jsonb);\n  if data->'fees' <> 'null'::jsonb then\n    insert into efor_private.parameter_versions(scope,scope_ref,effective_month,revision,"values") values('default','','2026-12',1,data->'fees');\n  end if;\n  perform efor_private.bump(null,'legacy_bootstrap',jsonb_build_object('month','2026-11','paidTasks',jsonb_array_length(data->'paidTaskKeys'),'staffCount',jsonb_array_length(data->'people')));\nend $bootstrap$;\ncommit;\n`;
}
