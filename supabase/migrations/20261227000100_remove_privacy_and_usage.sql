begin;

drop function if exists public.record_app_open(uuid, uuid, smallint);
drop function if exists public.get_app_usage(date);
drop function if exists public.review_privacy_request(uuid);
drop function if exists public.cleanup_privacy_data();

drop table if exists public.app_opens;
drop table if exists public.usage_consents;
drop table if exists public.privacy_requests;

delete from public.rate_limit_events
where bucket = 'create_feedback'
  and (key_hash like 'privacy-contact:%' or key_hash like 'privacy-consent:%');

commit;
