begin;
create function efor_private.current_month() returns text
language sql stable set search_path = '' as $$ select to_char(now() at time zone 'Europe/Istanbul','YYYY-MM') $$;

create function public.efor_account(actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return jsonb_build_object('role',efor_private.require_account(actor));
end $$;

create function public.efor_state(actor uuid, admin_only boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st efor_private.runtime_state; result jsonb; begin
  select * into st from efor_private.runtime_state where singleton for share;
  perform efor_private.require_account(actor,admin_only);
  select jsonb_build_object(
    'currentMonth',efor_private.current_month(),'revision',st.revision::text,'sourceStatus',st.source_status,'migrationReady',st.migration_ready,
    'source',(select payload from efor_private.source_runs where id=st.current_source),
    'sourceRunId',st.current_source,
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

create function public.efor_final(actor uuid, target_month text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb; begin
  perform efor_private.require_account(actor);
  select payload into result from efor_private.final_snapshots where month=target_month;
  return result;
end $$;
create function public.efor_audit(actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$ begin
  perform efor_private.require_account(actor,true);
  return coalesce((select jsonb_agg(to_jsonb(x) order by id desc) from (select * from efor_private.audit_events order by id desc limit 200) x),'[]'::jsonb);
end $$;

create function public.efor_admin_command(actor uuid, expected_revision text, command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare action text; scope_name text; reference text; affected uuid; rev integer; result jsonb; m text; begin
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

create function public.efor_begin_import(request_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st efor_private.runtime_state; run efor_private.source_runs; begin
  select * into st from efor_private.runtime_state where singleton for update;
  -- Kesilen bir job, sonraki gece bütün aktarımı kalıcı olarak kilitlemesin.
  if st.source_status='running' and exists(select 1 from efor_private.source_runs where id=st.active_run and started_at<now()-interval '30 minutes') then
    update efor_private.source_runs set status='failed',error_code='interrupted',finished_at=now() where id=st.active_run;
    update efor_private.runtime_state set active_run=null,source_status='failed' where singleton;
    perform efor_private.bump(null,'import_interrupted',jsonb_build_object('runId',st.active_run));
    st.source_status:='failed'; st.active_run:=null;
  end if;
  select * into run from efor_private.source_runs r where r.request_key=efor_begin_import.request_key;
  if found then return jsonb_build_object('id',run.id,'status',run.status); end if;
  if st.source_status='running' then raise exception 'import_running'; end if;
  insert into efor_private.source_runs(request_key,status) values(request_key,'running') returning * into run;
  update efor_private.runtime_state set active_run=run.id,source_status='running' where singleton;
  perform efor_private.bump(null,'import_started',jsonb_build_object('runId',run.id));
  return jsonb_build_object('id',run.id,'status',run.status);
end $$;
create function public.efor_finish_import(run_id uuid, source_payload jsonb, error_code text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st efor_private.runtime_state; previous efor_private.source_runs; rev text; begin
  select * into st from efor_private.runtime_state where singleton for update;
  select * into previous from efor_private.source_runs where id=run_id;
  if previous.status='success' and error_code is null then
    if previous.payload <> source_payload then raise exception 'idempotency_conflict'; end if;
    return jsonb_build_object('revision',st.revision::text,'status','success');
  end if;
  if st.active_run is distinct from run_id or st.source_status <> 'running' then raise exception 'invalid_import_run'; end if;
  if error_code is null then
    if source_payload is null or jsonb_typeof(source_payload)<>'object' then raise exception 'invalid_source'; end if;
    update efor_private.source_runs set status='success',payload=source_payload,finished_at=now() where id=run_id;
    update efor_private.runtime_state set current_source=run_id,active_run=null,source_status='success' where singleton;
  else
    update efor_private.source_runs set status='failed',error_code=efor_finish_import.error_code,finished_at=now() where id=run_id;
    update efor_private.runtime_state set active_run=null,source_status='failed' where singleton;
  end if;
  rev:=efor_private.bump(null,case when error_code is null then 'import_succeeded' else 'import_failed' end,jsonb_build_object('runId',run_id,'errorCode',error_code));
  -- İki başarılı çekim yeterlidir; kesin dökümler girdilerini kendi içinde taşır.
  delete from efor_private.source_runs where status='success' and id<>run_id and id not in (select id from efor_private.source_runs where status='success' order by finished_at desc,id desc limit 2);
  return jsonb_build_object('revision',rev,'status',case when error_code is null then 'success' else 'failed' end);
end $$;

-- Parola deneme sınırı tüm sunucu örnekleri arasında kalıcıdır; ham IP tutulmaz.
create function public.efor_login_limit(bucket_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare attempts_count integer; begin
  if bucket_key !~ '^[0-9a-f]{64}$' then raise exception 'invalid_bucket'; end if;
  insert into efor_private.login_attempts(bucket,attempts) values(bucket_key,1)
  on conflict(bucket) do update set
    attempts=case when efor_private.login_attempts.window_start<now()-interval '10 minutes' then 1 else efor_private.login_attempts.attempts+1 end,
    window_start=case when efor_private.login_attempts.window_start<now()-interval '10 minutes' then now() else efor_private.login_attempts.window_start end
  returning attempts into attempts_count;
  delete from efor_private.login_attempts where window_start<now()-interval '1 day';
  return attempts_count<=10;
end $$;

create function efor_private.account_changed() returns trigger
language plpgsql set search_path = '' as $$ begin
  perform 1 from efor_private.runtime_state where singleton for update;
  perform efor_private.bump(null,'account_changed',jsonb_build_object('operation',tg_op));
  if tg_op='DELETE' then return old; end if; return new;
end $$;
create trigger account_revision before insert or update or delete on efor_private.app_accounts for each row execute function efor_private.account_changed();

-- Yeni public RPC'ler varsayılan PUBLIC EXECUTE ile bırakılmaz.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'efor_%' loop
    execute format('revoke all on function %s from public, anon, authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end $$;
revoke all on all functions in schema efor_private from public,anon,authenticated,service_role;
commit;
