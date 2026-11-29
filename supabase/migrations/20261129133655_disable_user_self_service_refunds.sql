-- Disable customer-facing refund requests while preserving manual administrator handling and audit history.
begin;

revoke all on function public.get_my_membership_refunds_json()
  from public, anon, authenticated;
revoke all on function public.request_membership_refund_json(uuid, text)
  from public, anon, authenticated;

grant execute on function public.get_my_membership_refunds_json()
  to service_role;
grant execute on function public.request_membership_refund_json(uuid, text)
  to service_role;

do $verify$
begin
  if has_function_privilege('anon', 'public.get_my_membership_refunds_json()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.get_my_membership_refunds_json()', 'EXECUTE') then
    raise exception 'self_service_refund_read_rpc_still_executable';
  end if;

  if has_function_privilege('anon', 'public.request_membership_refund_json(uuid, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.request_membership_refund_json(uuid, text)', 'EXECUTE') then
    raise exception 'self_service_refund_request_rpc_still_executable';
  end if;

  if not has_function_privilege('service_role', 'public.get_my_membership_refunds_json()', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.request_membership_refund_json(uuid, text)', 'EXECUTE') then
    raise exception 'service_role_refund_access_missing';
  end if;

  if not has_function_privilege('authenticated', 'public.admin_get_membership_refund_queue_count()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.admin_list_membership_refund_queue(integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.admin_approve_membership_refund_json(uuid, text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.admin_reject_membership_refund_json(uuid, text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.admin_complete_membership_refund_json(uuid, text, numeric)', 'EXECUTE') then
    raise exception 'administrator_refund_workflow_access_changed';
  end if;
end;
$verify$;

commit;
