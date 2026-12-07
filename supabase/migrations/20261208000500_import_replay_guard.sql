begin;
-- NULL must not bypass the successful import replay check.
create or replace function public.efor_finish_import(run_id uuid, source_payload jsonb, error_code text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st efor_private.runtime_state; previous efor_private.source_runs; rev text; begin
  select * into st from efor_private.runtime_state where singleton for update;
  select * into previous from efor_private.source_runs where id=run_id;
  if previous.status='success' and error_code is null then
    if previous.payload is distinct from source_payload then raise exception 'idempotency_conflict'; end if;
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
commit;
