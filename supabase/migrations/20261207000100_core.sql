begin;
create schema if not exists efor_private;
revoke all on schema efor_private from public, anon, authenticated, service_role;
alter default privileges in schema efor_private revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema efor_private revoke execute on functions from public, anon, authenticated, service_role;

create table efor_private.runtime_state (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 0 check (revision >= 0),
  source_status text not null default 'idle' check (source_status in ('idle','running','success','failed')),
  current_source uuid,
  active_run uuid,
  migration_ready boolean not null default false
);
insert into efor_private.runtime_state(singleton) values (true);
create table efor_private.app_accounts (
  user_id uuid primary key references auth.users(id) on delete restrict,
  app_role text not null check (app_role in ('employee','admin')),
  enabled boolean not null default true
);
create table efor_private.staff (
  member_id text primary key check (length(member_id) between 1 and 200),
  display_name text not null check (length(trim(display_name)) between 1 and 200),
  active_from text not null check (active_from ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  inactive_from text check (inactive_from ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and inactive_from > active_from),
  excluded boolean not null default false
);
create table efor_private.titles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200)
);
create table efor_private.periods (
  month text primary key check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and month >= '2026-11'),
  status text not null default 'open' check (status in ('open','closed')),
  format text not null default 'v2' check (format in ('v1','v2')),
  check ((month = '2026-11' and format = 'v1' and status = 'closed') or (month >= '2026-12' and format = 'v2'))
);
create table efor_private.parameter_versions (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('default','rules','title','personal')),
  scope_ref text not null default '',
  title_id uuid references efor_private.titles(id) on delete restrict,
  member_id text references efor_private.staff(member_id) on delete restrict,
  effective_month text not null check (effective_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and effective_month >= '2026-12'),
  revision integer not null check (revision > 0),
  "values" jsonb not null check (jsonb_typeof("values") = 'object'),
  unique(scope, scope_ref, effective_month, revision),
  check ((scope in ('default','rules') and scope_ref = '' and title_id is null and member_id is null)
    or (scope = 'title' and scope_ref = title_id::text and title_id is not null and member_id is null)
    or (scope = 'personal' and scope_ref = member_id and member_id is not null and title_id is null))
);
create table efor_private.assignment_versions (
  id uuid primary key default gen_random_uuid(),
  member_id text not null references efor_private.staff(member_id) on delete restrict,
  title_id uuid references efor_private.titles(id) on delete restrict,
  effective_month text not null check (effective_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and effective_month >= '2026-12'),
  revision integer not null check (revision > 0),
  unique(member_id, effective_month, revision)
);
create table efor_private.source_runs (
  id uuid primary key default gen_random_uuid(),
  request_key uuid not null unique,
  status text not null check (status in ('running','success','failed')),
  payload jsonb,
  error_code text check (error_code is null or error_code in ('source_fetch_failed','invalid_source','interrupted')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  check ((status = 'success' and payload is not null and finished_at is not null)
    or (status = 'running' and payload is null and finished_at is null)
    or (status = 'failed' and payload is null and finished_at is not null))
);
alter table efor_private.runtime_state add foreign key(current_source) references efor_private.source_runs(id) on delete restrict;
alter table efor_private.runtime_state add foreign key(active_run) references efor_private.source_runs(id) on delete restrict;
create table efor_private.adjustments (
  id uuid primary key default gen_random_uuid(),
  member_id text not null references efor_private.staff(member_id) on delete restrict,
  source_month text not null check (source_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  target_month text not null references efor_private.periods(month) on delete restrict,
  amount_net text not null check (amount_net ~ '^[0-9]+([.][0-9]{1,2})?$' and amount_net::numeric > 0),
  direction text not null check (direction in ('credit','debit')),
  reason text not null check (length(trim(reason)) between 1 and 2000),
  agreed boolean not null check (agreed),
  check (source_month < target_month)
);
create table efor_private.review_snapshots (
  id uuid primary key default gen_random_uuid(),
  month text not null references efor_private.periods(month) on delete restrict,
  actor_id uuid not null references efor_private.app_accounts(user_id) on delete restrict,
  base_revision bigint not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '1 day')
);
create table efor_private.final_snapshots (
  month text primary key references efor_private.periods(month) on delete restrict deferrable initially deferred,
  review_id uuid unique references efor_private.review_snapshots(id) on delete restrict,
  actor_id uuid references efor_private.app_accounts(user_id) on delete restrict,
  request_key uuid unique,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  finalized_at timestamptz not null default now()
);
create table efor_private.paid_tasks (
  task_key text primary key,
  month text not null references efor_private.final_snapshots(month) on delete restrict
);
create table efor_private.audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid references efor_private.app_accounts(user_id) on delete restrict,
  event text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table efor_private.login_attempts (
  bucket text primary key,
  window_start timestamptz not null default now(),
  attempts integer not null check (attempts > 0)
);

-- RLS, ACL ve RPC kısıtları birlikte kullanılır. Tarayıcı bu tablolara erişemez.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'efor_private' loop
    execute format('alter table efor_private.%I enable row level security',t.tablename);
    execute format('revoke all on efor_private.%I from public, anon, authenticated, service_role',t.tablename);
  end loop;
end $$;
revoke all on all sequences in schema efor_private from public, anon, authenticated, service_role;

create function efor_private.deny_mutation() returns trigger
language plpgsql set search_path = '' as $$ begin
  raise exception using message = 'immutable_record', errcode = 'P0001';
end $$;
do $$ declare t text; begin
  foreach t in array array['parameter_versions','assignment_versions','review_snapshots','final_snapshots','paid_tasks','audit_events'] loop
    execute format('create trigger immutable_row before update or delete on efor_private.%I for each row execute function efor_private.deny_mutation()',t);
    execute format('create trigger immutable_truncate before truncate on efor_private.%I for each statement execute function efor_private.deny_mutation()',t);
  end loop;
end $$;
create function efor_private.guard_period_data() returns trigger
language plpgsql set search_path = '' as $$
declare m text; begin
  perform 1 from efor_private.runtime_state where singleton for update;
  if tg_table_name = 'adjustments' then
    if tg_op <> 'INSERT' and exists(select 1 from efor_private.periods where month = old.target_month and status = 'closed') then
      raise exception 'closed_period';
    end if;
    if tg_op <> 'DELETE' and not exists(select 1 from efor_private.periods where month = new.target_month and status = 'open') then
      raise exception 'not_open_period';
    end if;
  elsif tg_table_name in ('parameter_versions','assignment_versions') then
    m := new.effective_month;
    if exists(select 1 from efor_private.periods where month >= m and status = 'closed') then
      raise exception 'closed_effective_period';
    end if;
  elsif tg_table_name = 'periods' then
    if tg_op <> 'INSERT' and old.status = 'closed' then raise exception 'closed_period'; end if;
    if tg_op = 'DELETE' then raise exception 'period_delete_forbidden'; end if;
    if tg_op = 'INSERT' and new.month > '2026-12' and not exists(
      select 1 from efor_private.periods where month=to_char((new.month||'-01')::date-interval '1 month','YYYY-MM')
    ) then raise exception 'missing_previous_period'; end if;
    if tg_op = 'UPDATE' and (new.month <> old.month or new.format <> old.format) then raise exception 'invalid_period_change'; end if;
    if new.status = 'closed' and not exists(select 1 from efor_private.final_snapshots where month = new.month) then raise exception 'snapshot_required'; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger protect_adjustments before insert or update or delete on efor_private.adjustments for each row execute function efor_private.guard_period_data();
create trigger protect_parameters before insert on efor_private.parameter_versions for each row execute function efor_private.guard_period_data();
create trigger protect_assignments before insert on efor_private.assignment_versions for each row execute function efor_private.guard_period_data();
create trigger protect_period before insert or update or delete on efor_private.periods for each row execute function efor_private.guard_period_data();

create function efor_private.require_account(actor uuid, admin_only boolean default false) returns text
language plpgsql set search_path = '' as $$
declare r text; begin
  select app_role into r from efor_private.app_accounts where user_id = actor and enabled;
  if r is null or (admin_only and r <> 'admin') then raise exception 'forbidden'; end if;
  return r;
end $$;
create function efor_private.assert_revision(expected text) returns void
language plpgsql set search_path = '' as $$ begin
  if expected is null or expected !~ '^[0-9]+$' or not exists(select 1 from efor_private.runtime_state where singleton and revision::text = expected) then
    raise exception 'stale_revision';
  end if;
end $$;
create function efor_private.bump(actor uuid, event_name text, details jsonb default '{}') returns text
language plpgsql set search_path = '' as $$
declare rev text; begin
  update efor_private.runtime_state set revision = revision + 1 where singleton returning revision::text into rev;
  insert into efor_private.audit_events(actor_id,event,detail) values(actor,event_name,details);
  return rev;
end $$;
commit;
