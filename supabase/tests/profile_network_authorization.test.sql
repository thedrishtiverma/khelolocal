begin;

select plan(18);

select has_table('public', 'profile_connection_requests', 'connection requests are stored relationally');
select has_table('public', 'profile_follows', 'follows are stored relationally');
select has_table('public', 'profile_blocks', 'blocks are stored relationally');
select has_table('public', 'saved_profiles', 'saved profiles are stored relationally');
select has_table('public', 'profile_notifications', 'network notifications are stored relationally');

select has_function('public', 'request_profile_connection', array['uuid', 'text'], 'connection requests use a server-side RPC');
select has_function('public', 'respond_profile_connection', array['uuid', 'text'], 'request responses use a server-side RPC');
select has_function('public', 'cancel_profile_connection', array['uuid'], 'request cancellation uses a server-side RPC');
select has_function('public', 'remove_profile_connection', array['uuid'], 'connection removal uses a server-side RPC');
select has_function('public', 'set_profile_follow', array['uuid', 'boolean'], 'follow changes use a server-side RPC');
select has_function('public', 'set_saved_profile', array['uuid', 'boolean'], 'saved profile changes use a server-side RPC');
select has_function('public', 'set_profile_block', array['uuid', 'boolean'], 'blocking uses a server-side RPC');
select has_function('public', 'mark_profile_notification_read', array['uuid'], 'notification read state is recipient-scoped');
select has_function('public', 'mark_all_profile_notifications_read', array[]::text[], 'mark-all notification read state is recipient-scoped');

select ok(
  not has_table_privilege('anon', 'public.profile_connection_requests', 'select'),
  'anonymous users cannot read private connection requests'
);
select ok(
  not has_table_privilege('anon', 'public.profile_notifications', 'select'),
  'anonymous users cannot read private notifications'
);
select ok(
  has_table_privilege('authenticated', 'public.profile_connection_requests', 'select'),
  'authenticated users can read only rows allowed by RLS'
);
select ok(
  has_function_privilege('authenticated', 'public.request_profile_connection(uuid,text)', 'execute'),
  'authenticated users can submit connection requests through the guarded RPC'
);
select ok(
  not has_function_privilege('anon', 'public.request_profile_connection(uuid,text)', 'execute'),
  'anonymous users cannot submit connection requests'
);

select * from finish();
rollback;
