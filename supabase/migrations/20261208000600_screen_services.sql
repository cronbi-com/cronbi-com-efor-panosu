begin;
-- UI commands remain one transaction and advance the shared revision once.
create or replace function public.efor_state(actor uuid, admin_only boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st efor_private.runtime_state; result jsonb; begin
  select * into st from efor_private.runtime_state where singleton for share;
  perform efor_private.require_account(actor,admin_only);
  select jsonb_build_object(
    'currentMonth',efor_private.current_month(),'revision',st.revision::text,'sourceStatus',st.source_status,'migrationReady',st.migration_ready,
    'source',(select payload from efor_private.source_runs where id=st.current_source),
    'sourceRunId',st.current_source,
    'sourceSyncedAt',(select finished_at from efor_private.source_runs where id=st.current_source),
    'staff',coalesce((select jsonb_agg(to_jsonb(s) order by member_id) from efor_private.staff s),'[]'::jsonb),
    'titles',coalesce((select jsonb_agg(to_jsonb(t) order by id) from efor_private.titles t),'[]'::jsonb),
    'parameters',coalesce((select jsonb_agg(to_jsonb(v) order by effective_month,revision,id) from efor_private.parameter_versions v),'[]'::jsonb),
    'assignments',coalesce((select jsonb_agg(to_jsonb(v) order by effective_month,revision,id) from efor_private.assignment_versions v),'[]'::jsonb),
    'periods',coalesce((select jsonb_agg(jsonb_build_object('month',month,'status',status,'format',format) order by month) from efor_private.periods),'[]'::jsonb),
    'adjustments',coalesce((select jsonb_agg(to_jsonb(a) order by id) from efor_private.adjustments a),'[]'::jsonb),
    'paidTaskKeys',coalesce((select jsonb_agg(task_key order by task_key) from efor_private.paid_tasks),'[]'::jsonb),
    'seenUnrated',coalesce((select jsonb_agg(x) from efor_private.final_snapshots f cross join lateral jsonb_array_elements(coalesce(f.payload->'seenUnrated','[]'::jsonb)) x),'[]'::jsonb)
  ) into result;
  return result;
end $$;

create or replace function public.efor_admin_command(actor uuid, expected_revision text, command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare action text; scope_name text; reference text; affected uuid; rev integer; result jsonb; m text; member_key text; begin
  perform 1 from efor_private.runtime_state where singleton for update;
  perform efor_private.require_account(actor,true);
  perform efor_private.assert_revision(expected_revision);
  action:=command->>'type';
  case action
    when 'open_period' then
      insert into efor_private.periods(month) values(command->>'month');
    when 'save_staff' then
      insert into efor_private.staff(member_id,display_name,active_from,inactive_from,excluded)
      values(command->>'memberId',command->>'displayName',command->>'activeFrom',command->>'inactiveFrom',coalesce((command->>'excluded')::boolean,false))
      on conflict(member_id) do update set display_name=excluded.display_name,active_from=excluded.active_from,inactive_from=excluded.inactive_from,excluded=excluded.excluded;
    when 'save_title' then
      affected:=coalesce((command->>'id')::uuid,gen_random_uuid());
      insert into efor_private.titles(id,name) values(affected,command->>'name')
      on conflict(id) do update set name=excluded.name;
    when 'save_parameter' then
      scope_name:=command->>'scope';
      reference:=coalesce(command->>'scopeRef','');
      m:=command->>'effectiveMonth';
      select coalesce(max(revision),0)+1 into rev from efor_private.parameter_versions where scope=scope_name and scope_ref=reference and effective_month=m;
      insert into efor_private.parameter_versions(scope,scope_ref,title_id,member_id,effective_month,revision,"values")
      values(scope_name,reference,case when scope_name='title' then reference::uuid end,case when scope_name='personal' then reference end,m,rev,command->'values') returning id into affected;
    when 'save_title_with_fees' then
      affected:=coalesce((command->>'id')::uuid,gen_random_uuid());
      insert into efor_private.titles(id,name) values(affected,command->>'name')
      on conflict(id) do update set name=excluded.name;
      m:=command->>'effectiveMonth';
      select coalesce(max(revision),0)+1 into rev from efor_private.parameter_versions where scope='title' and scope_ref=affected::text and effective_month=m;
      insert into efor_private.parameter_versions(scope,scope_ref,title_id,effective_month,revision,"values")
      values('title',affected::text,affected,m,rev,command->'values');
    when 'assign_titles' then
      if jsonb_typeof(command->'memberIds') is distinct from 'array' then raise exception 'invalid_member_selection'; end if;
      if jsonb_array_length(command->'memberIds') not between 1 and 200 then raise exception 'invalid_member_selection'; end if;
      if (select count(distinct id) from jsonb_array_elements_text(command->'memberIds') id) <> jsonb_array_length(command->'memberIds') then raise exception 'duplicate_member_selection'; end if;
      m:=command->>'effectiveMonth';
      for member_key in select id from jsonb_array_elements_text(command->'memberIds') id order by id loop
        select coalesce(max(revision),0)+1 into rev from efor_private.assignment_versions where member_id=member_key and effective_month=m;
        insert into efor_private.assignment_versions(member_id,title_id,effective_month,revision)
        values(member_key,(command->>'titleId')::uuid,m,rev);
      end loop;
    when 'assign_title' then
      m:=command->>'effectiveMonth';
      select coalesce(max(revision),0)+1 into rev from efor_private.assignment_versions where member_id=command->>'memberId' and effective_month=m;
      insert into efor_private.assignment_versions(member_id,title_id,effective_month,revision)
      values(command->>'memberId',(command->>'titleId')::uuid,m,rev) returning id into affected;
    when 'save_adjustment' then
      affected:=coalesce((command->>'id')::uuid,gen_random_uuid());
      insert into efor_private.adjustments(id,member_id,source_month,target_month,amount_net,direction,reason,agreed)
      values(affected,command->>'memberId',command->>'sourceMonth',command->>'targetMonth',command->>'amountNet',command->>'direction',command->>'reason',(command->>'agreed')::boolean)
      on conflict(id) do update set member_id=excluded.member_id,source_month=excluded.source_month,target_month=excluded.target_month,amount_net=excluded.amount_net,direction=excluded.direction,reason=excluded.reason,agreed=excluded.agreed;
    when 'delete_adjustment' then
      affected:=(command->>'id')::uuid;
      delete from efor_private.adjustments where id=affected;
      if not found then raise exception 'not_found'; end if;
    else raise exception 'unknown_command';
  end case;
  return jsonb_build_object('revision',efor_private.bump(actor,action,command),'id',affected);
end $$;

commit;
