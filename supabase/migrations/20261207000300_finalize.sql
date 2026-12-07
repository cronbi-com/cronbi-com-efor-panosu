begin;
create function public.efor_save_review(actor uuid, expected_revision text, target_month text, computed_payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st efor_private.runtime_state; review_id uuid; begin
  select * into st from efor_private.runtime_state where singleton for update;
  perform efor_private.require_account(actor,true);
  perform efor_private.assert_revision(expected_revision);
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

create function public.efor_finalize(actor uuid, review_id uuid, expected_revision text, request_key uuid, meeting_confirmed boolean) returns jsonb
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

-- Önizleme içeriği değişmez; yalnız süresi dolmuş ve kesin döküme bağlı olmayanlar temizlenebilir.
drop trigger immutable_row on efor_private.review_snapshots;
create function efor_private.guard_review() returns trigger
language plpgsql set search_path = '' as $$ begin
  if tg_op='UPDATE' or old.expires_at>now() or exists(select 1 from efor_private.final_snapshots where review_id=old.id) then raise exception 'immutable_record'; end if;
  return old;
end $$;
create trigger immutable_review before update or delete on efor_private.review_snapshots for each row execute function efor_private.guard_review();
create function public.efor_cleanup_reviews() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; begin
  delete from efor_private.review_snapshots r where expires_at<=now() and not exists(select 1 from efor_private.final_snapshots f where f.review_id=r.id);
  get diagnostics n=row_count;
  return n;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'efor_%' loop
    execute format('revoke all on function %s from public, anon, authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end $$;
revoke all on all functions in schema efor_private from public,anon,authenticated,service_role;
commit;
