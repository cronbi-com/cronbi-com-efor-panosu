begin;
-- Önerilen ayar, gerçek kısıtlardan geçer; alt işlem geri alınarak kayıt bırakılmaz.
create function public.efor_preview_command(actor uuid, expected_revision text, command jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare before_state jsonb; after_state jsonb; proposed_result jsonb; begin
  perform 1 from efor_private.runtime_state where singleton for update;
  perform efor_private.require_account(actor,true);
  perform efor_private.assert_revision(expected_revision);
  before_state:=public.efor_state(actor,true);
  begin
    proposed_result:=public.efor_admin_command(actor,expected_revision,command);
    after_state:=public.efor_state(actor,true);
    raise sqlstate 'PT001';
  exception when sqlstate 'PT001' then null;
  end;
  return jsonb_build_object('revision',expected_revision,'before',before_state,'after',after_state,'proposed',proposed_result);
end $$;
revoke all on function public.efor_preview_command(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.efor_preview_command(uuid,text,jsonb) to service_role;
commit;
