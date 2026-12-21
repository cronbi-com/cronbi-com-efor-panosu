begin;
create table efor_private.task_exclusions (
  task_key text primary key check(length(task_key) between 1 and 800),
  reason text not null check(length(trim(reason)) between 1 and 2000),
  enabled boolean not null,
  actor_id uuid not null references efor_private.app_accounts(user_id),
  decided_month text not null references efor_private.periods(month),
  updated_at timestamptz not null default now()
);
create table efor_private.close_preparations (
  actor_id uuid not null references efor_private.app_accounts(user_id),
  month text not null references efor_private.periods(month),
  request_key uuid not null unique,
  source_run_id uuid,
  started_at timestamptz not null default clock_timestamp(),
  primary key(actor_id,month)
);
create table efor_private.sizing_operations (
  request_key uuid primary key,
  actor_id uuid not null references efor_private.app_accounts(user_id),
  month text not null references efor_private.periods(month),
  task_key text not null,
  size text not null check(size in ('S','M','L')),
  expected_labels jsonb not null check(jsonb_typeof(expected_labels)='array'),
  target_labels jsonb not null check(jsonb_typeof(target_labels)='array' and jsonb_array_length(target_labels)>0),
  status text not null check(status in ('writing','uncertain','verified','failed')),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz
);
do $$ declare t text; begin
  foreach t in array array['task_exclusions','close_preparations','sizing_operations'] loop
    execute format('alter table efor_private.%I enable row level security',t);
    execute format('revoke all on efor_private.%I from public,anon,authenticated,service_role',t);
  end loop;
end $$;

create function efor_private.assert_source_task(k text) returns void
language plpgsql set search_path='' as $$
declare source jsonb; identity jsonb; begin
  select r.payload into source from efor_private.runtime_state st join efor_private.source_runs r on r.id=st.current_source where st.singleton;
  identity:=k::jsonb;
  if jsonb_typeof(identity)<>'array' or jsonb_array_length(identity)<>2
    or identity->>0 is distinct from source->>'projectId'
    or not exists(select 1 from jsonb_array_elements(source->'items') i where i->>'id'=identity->>1)
    or exists(select 1 from efor_private.paid_tasks where task_key=k)
    then raise exception 'invalid_task_selection'; end if;
end $$;

create function public.efor_task_exclusions(actor uuid,expected_revision text,target_month text,task_keys jsonb,exclusion_reason text,exclusion_enabled boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare k text; begin
  perform 1 from efor_private.runtime_state where singleton for update;
  perform efor_private.require_account(actor,true);
  perform efor_private.assert_revision(expected_revision);
  if not exists(select 1 from efor_private.periods where month=target_month and status='open' and format='v2') then raise exception 'not_open_period'; end if;
  if jsonb_typeof(task_keys) is distinct from 'array' or jsonb_array_length(task_keys) not between 1 and 200
    or exclusion_enabled is null or length(trim(exclusion_reason)) not between 1 and 2000 then raise exception 'invalid_task_selection'; end if;
  for k in select distinct value from jsonb_array_elements_text(task_keys) loop
    perform efor_private.assert_source_task(k);
    insert into efor_private.task_exclusions(task_key,reason,enabled,actor_id,decided_month)
    values(k,exclusion_reason,exclusion_enabled,actor,target_month)
    on conflict(task_key) do update set reason=excluded.reason,enabled=excluded.enabled,actor_id=excluded.actor_id,decided_month=excluded.decided_month,updated_at=clock_timestamp();
  end loop;
  return jsonb_build_object('revision',efor_private.bump(actor,'task_exclusion_changed',jsonb_build_object('month',target_month,'taskKeys',task_keys,'reason',exclusion_reason,'enabled',exclusion_enabled)));
end $$;

create function public.efor_begin_close(actor uuid,expected_revision text,target_month text,request_key uuid) returns void
language plpgsql security definer set search_path='' as $$
declare st efor_private.runtime_state; begin
  select * into st from efor_private.runtime_state where singleton for update;
  perform efor_private.require_account(actor,true);
  perform efor_private.assert_revision(expected_revision);
  if not exists(select 1 from efor_private.periods where month=target_month and status='open' and format='v2') then raise exception 'not_open_period'; end if;
  if st.active_run is not null then raise exception 'import_running'; end if;
  if exists(select 1 from efor_private.source_runs r where r.request_key=efor_begin_close.request_key) then raise exception 'idempotency_conflict'; end if;
  if exists(select 1 from efor_private.sizing_operations where status in ('writing','uncertain')) then raise exception 'sizing_pending'; end if;
  insert into efor_private.close_preparations(actor_id,month,request_key)
  values(actor,target_month,request_key)
  on conflict(actor_id,month) do update set request_key=excluded.request_key,source_run_id=null,started_at=clock_timestamp();
end $$;
create function public.efor_complete_close(actor uuid,target_month text,request_key uuid) returns void
language plpgsql security definer set search_path='' as $$
declare st efor_private.runtime_state; begin
  select * into st from efor_private.runtime_state where singleton for update;
  perform efor_private.require_account(actor,true);
  if st.source_status<>'success' or st.active_run is not null then raise exception 'source_not_ready'; end if;
  update efor_private.close_preparations p set source_run_id=st.current_source
  where p.actor_id=actor and p.month=target_month and p.request_key=efor_complete_close.request_key
    and exists(select 1 from efor_private.source_runs r where r.id=st.current_source and r.request_key=p.request_key and r.status='success');
  if not found then raise exception 'close_not_prepared'; end if;
end $$;
create function efor_private.assert_close_ready(actor uuid,target_month text) returns void
language plpgsql set search_path='' as $$
declare st efor_private.runtime_state; begin
  select * into st from efor_private.runtime_state where singleton;
  if exists(select 1 from efor_private.sizing_operations where status in ('writing','uncertain')) then raise exception 'sizing_pending'; end if;
  if st.source_status<>'success' or st.active_run is not null then raise exception 'source_not_ready'; end if;
  if not exists(select 1 from efor_private.close_preparations p join efor_private.source_runs r on r.id=p.source_run_id
    where p.actor_id=actor and p.month=target_month and p.source_run_id=st.current_source and r.request_key=p.request_key
      and (p.started_at at time zone 'Europe/Istanbul') >= ((target_month||'-01')::date + interval '1 month')
      and not exists(select 1 from efor_private.sizing_operations o where o.status='verified' and o.finished_at>r.started_at))
    then raise exception 'close_not_prepared'; end if;
end $$;

create function public.efor_size_begin(actor uuid,expected_revision text,target_month text,request_key uuid,task_key text,target_size text,expected_labels jsonb,target_labels jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare op efor_private.sizing_operations; st efor_private.runtime_state; begin
  select * into st from efor_private.runtime_state where singleton for update;
  perform efor_private.require_account(actor,true);
  select * into op from efor_private.sizing_operations o where o.request_key=efor_size_begin.request_key;
  if found then
    if op.actor_id<>actor or op.month<>target_month or op.task_key<>efor_size_begin.task_key or op.size<>target_size or op.expected_labels is distinct from efor_size_begin.expected_labels then raise exception 'idempotency_conflict'; end if;
    return to_jsonb(op)||jsonb_build_object('created',false);
  end if;
  perform efor_private.assert_revision(expected_revision);
  if not exists(select 1 from efor_private.periods where month=target_month and status='open' and format='v2') then raise exception 'not_open_period'; end if;
  perform efor_private.assert_source_task(task_key);
  if st.active_run is not null then raise exception 'import_running'; end if;
  if exists(select 1 from efor_private.sizing_operations where status in ('writing','uncertain')) then raise exception 'sizing_pending'; end if;
  update efor_private.close_preparations set source_run_id=null;
  insert into efor_private.sizing_operations(request_key,actor_id,month,task_key,size,expected_labels,target_labels,status)
  values(request_key,actor,target_month,task_key,target_size,expected_labels,target_labels,'writing') returning * into op;
  perform efor_private.bump(actor,'task_sizing_started',jsonb_build_object('requestKey',request_key,'month',target_month,'taskKey',task_key,'size',target_size));
  return to_jsonb(op)||jsonb_build_object('created',true);
end $$;
create function public.efor_size_finish(actor uuid,request_key uuid,result_status text) returns void
language plpgsql security definer set search_path='' as $$
declare op efor_private.sizing_operations; begin
  perform 1 from efor_private.runtime_state where singleton for update;
  perform efor_private.require_account(actor,true);
  select * into op from efor_private.sizing_operations o where o.request_key=efor_size_finish.request_key for update;
  if not found or op.actor_id<>actor then raise exception 'forbidden'; end if;
  if result_status not in ('uncertain','verified','failed') then raise exception 'invalid_source'; end if;
  if op.status in ('verified','failed') then
    if op.status<>result_status then raise exception 'idempotency_conflict'; end if;
    return;
  end if;
  update efor_private.sizing_operations set status=result_status,finished_at=clock_timestamp() where sizing_operations.request_key=efor_size_finish.request_key;
  perform efor_private.bump(actor,'task_sizing_'||result_status,jsonb_build_object('requestKey',request_key,'taskKey',op.task_key,'size',op.size));
end $$;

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
    'taskExclusions',coalesce((select jsonb_agg(to_jsonb(e) order by task_key) from efor_private.task_exclusions e),'[]'::jsonb),
    'settledExcludedTaskKeys',coalesce((select jsonb_agg(distinct x) from efor_private.final_snapshots f cross join lateral jsonb_array_elements_text(coalesce(f.payload->'excludedTaskKeys','[]'::jsonb)) x),'[]'::jsonb),
    'closePreparations',coalesce((select jsonb_agg(jsonb_build_object('month',p.month,'sourceRunId',p.source_run_id,'startedAt',p.started_at)) from efor_private.close_preparations p where p.actor_id=actor and p.source_run_id=st.current_source),'[]'::jsonb),
    'sizingOperations',coalesce((select jsonb_agg(to_jsonb(o) order by started_at) from efor_private.sizing_operations o where o.status in ('writing','uncertain')),'[]'::jsonb),
    'seenUnrated',coalesce((select jsonb_agg(x) from efor_private.final_snapshots f cross join lateral jsonb_array_elements(coalesce(f.payload->'seenUnrated','[]'::jsonb)) x),'[]'::jsonb)
  ) into result;
  return result;
end $$;


create or replace function public.efor_begin_import(request_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st efor_private.runtime_state; run efor_private.source_runs; begin
  select * into st from efor_private.runtime_state where singleton for update;
  if exists(select 1 from efor_private.sizing_operations where status in ('writing','uncertain')) then raise exception 'sizing_pending'; end if;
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
create or replace function public.efor_save_review(actor uuid, expected_revision text, target_month text, computed_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st efor_private.runtime_state; review_id uuid; begin
  select * into st from efor_private.runtime_state where singleton for update;
  perform efor_private.require_account(actor,true);
  perform efor_private.assert_revision(expected_revision);
  if computed_payload->>'sourceRunId' is distinct from st.current_source::text then raise exception 'close_not_prepared'; end if;
  if not exists(select 1 from efor_private.periods where month=target_month and status='open' and format='v2') then raise exception 'not_open_period'; end if;
  if computed_payload->>'month' is distinct from target_month or computed_payload->>'inputRevision' is distinct from expected_revision
    or jsonb_typeof(computed_payload->'blockers') is distinct from 'array'
    or jsonb_typeof(computed_payload->'countedTaskKeys') is distinct from 'array'
    or jsonb_typeof(computed_payload->'people') is distinct from 'array'
    then raise exception 'invalid_review'; end if;
  insert into efor_private.review_snapshots(month,actor_id,base_revision,payload)
    values(target_month,actor,st.revision,computed_payload) returning id into review_id;
  return jsonb_build_object('reviewId',review_id,'revision',expected_revision,'payload',computed_payload);
end $$;

create or replace function public.efor_finalize(actor uuid, review_id uuid, expected_revision text, request_key uuid, meeting_confirmed boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st efor_private.runtime_state; review efor_private.review_snapshots; prior efor_private.final_snapshots; closed_month text; begin
  select * into st from efor_private.runtime_state where singleton for update;
  perform efor_private.require_account(actor,true);
  if meeting_confirmed is distinct from true then raise exception 'meeting_not_confirmed'; end if;
  select * into prior from efor_private.final_snapshots f where f.request_key=efor_finalize.request_key;
  if found then
    if prior.actor_id<>actor or prior.review_id<>efor_finalize.review_id then raise exception 'idempotency_conflict'; end if;
    return jsonb_build_object('month',prior.month,'payload',prior.payload,'replayed',true);
  end if;
  perform efor_private.assert_revision(expected_revision);
  select * into review from efor_private.review_snapshots r where r.id=efor_finalize.review_id;
  if not found or review.actor_id<>actor or review.base_revision::text<>expected_revision or review.expires_at<=now() then raise exception 'invalid_review'; end if;
  if not exists(select 1 from efor_private.periods where month=review.month and status='open' and format='v2') then raise exception 'not_open_period'; end if;
  if review.month >= efor_private.current_month() then raise exception 'month_not_ended'; end if;
  if exists(select 1 from efor_private.periods where status='open' and month<review.month) then raise exception 'older_open_period'; end if;
  if not st.migration_ready then raise exception 'migration_not_ready'; end if;
  if st.source_status<>'success' or st.active_run is not null then raise exception 'source_not_ready'; end if;
  perform efor_private.assert_close_ready(actor,review.month);
  if review.payload->>'sourceRunId' is distinct from st.current_source::text then raise exception 'close_not_prepared'; end if;
  if jsonb_array_length(review.payload->'blockers')<>0 then raise exception 'calculation_blocked'; end if;
  if jsonb_array_length(review.payload->'people')=0 then raise exception 'empty_staff'; end if;
  insert into efor_private.final_snapshots(month,review_id,actor_id,request_key,payload)
    values(review.month,review.id,actor,request_key,review.payload);
  insert into efor_private.paid_tasks(task_key,month)
    select distinct k,review.month from jsonb_array_elements_text(review.payload->'countedTaskKeys') k;
  update efor_private.periods set status='closed' where month=review.month;
  perform efor_private.bump(actor,'period_finalized',jsonb_build_object('month',review.month,'reviewId',review.id));
  return jsonb_build_object('month',review.month,'payload',review.payload,'replayed',false);
end $$;


do $$ declare f record; begin
  for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'efor_%' loop
    execute format('revoke all on function %s from public,anon,authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end $$;
revoke all on all functions in schema efor_private from public,anon,authenticated,service_role;
commit;
