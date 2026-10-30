-- Owner-only receipt sources and lifetime cost associations (decision 033).
alter table public.project_files add column visibility text not null default 'project'
 check (visibility in ('project','owners'));
grant insert(visibility) on public.project_files to authenticated;
alter table public.project_files add unique (organization_id,project_id,id);
alter table public.project_costs add unique (organization_id,project_id,id);
drop policy project_files_read on public.project_files;
create policy project_files_read on public.project_files for select to authenticated using (
 exists(select 1 from public.organization_memberships m where m.organization_id=project_files.organization_id
 and m.user_id=(select auth.uid()) and (project_files.visibility='project' or m.role='owner')));
-- Storage SELECT already uses an EXISTS over project_files under its RLS.
-- Historical journal payloads must disappear from member reads after restriction.
drop policy project_activity_read on public.project_activity;
create policy project_activity_read on public.project_activity for select to authenticated using (
 exists(select 1 from public.organization_memberships m where m.organization_id=project_activity.organization_id
 and m.user_id=(select auth.uid()) and (project_activity.visibility='member' or m.role='owner'))
 and (entity_type<>'file' or exists(select 1 from public.project_files f
 where f.organization_id=project_activity.organization_id and f.project_id=project_activity.project_id and f.id=entity_id)));

create function private.restrict_receipt(p_org uuid,p_project uuid,p_file uuid) returns public.project_files
language plpgsql security definer set search_path='' as $$
declare f public.project_files;
begin
 perform private.require_site_note_owner(p_org);
 select * into f from public.project_files where organization_id=p_org and project_id=p_project and id=p_file for update;
 if not found or f.state<>'ready' or f.mime_type not in ('image/jpeg','image/png','image/webp','application/pdf') then
 raise exception 'Receipt unavailable' using errcode='22023'; end if;
 update public.project_files set visibility='owners' where organization_id=p_org and id=p_file returning * into f;
 return f;
end $$;
create function public.restrict_receipt(p_org uuid,p_project uuid,p_file uuid) returns public.project_files
language sql security invoker set search_path='' as $$ select private.restrict_receipt(p_org,p_project,p_file) $$;

create table public.receipt_analyses (
 organization_id uuid not null, project_id uuid not null, file_id uuid not null,
 id uuid not null default gen_random_uuid(), request_id uuid not null, requested_by uuid not null references auth.users(id),
 status text not null default 'queued' check(status in ('queued','extracting','ready','failed')),
 model text not null check(length(model) between 1 and 100), prompt_version text not null check(prompt_version ~ '^[0-9a-f]{12}$'),
 failure_reason text check(failure_reason ~ '^[a-z_]{1,64}$'),
 result jsonb check(jsonb_typeof(result)='object' and octet_length(result::text)<=32768),
 source_hash text check(source_hash ~ '^[0-9a-f]{64}$'),
 usage jsonb not null default '{}' check(jsonb_typeof(usage)='object' and octet_length(usage::text)<=2048),
 created_at timestamptz not null default now(), lease_expires_at timestamptz not null,
 completed_at timestamptz, expires_at timestamptz, purged_at timestamptz,
 primary key(organization_id,id), unique(organization_id,request_id), unique(organization_id,project_id,file_id,id),
 foreign key(organization_id,project_id,file_id) references public.project_files(organization_id,project_id,id)
);
alter table public.receipt_analyses enable row level security;
revoke all on public.receipt_analyses from public,anon,authenticated;
grant select on public.receipt_analyses to authenticated;
create policy receipt_analyses_read on public.receipt_analyses for select to authenticated using (
 (expires_at is null or expires_at>now()) and exists(select 1 from public.organization_memberships m
 where m.organization_id=receipt_analyses.organization_id and m.user_id=(select auth.uid()) and m.role='owner'));
create index receipt_analyses_file on public.receipt_analyses(organization_id,project_id,file_id,created_at desc);
create index receipt_analyses_running on public.receipt_analyses(requested_by) where status in ('queued','extracting');

create table public.project_cost_receipts (
 organization_id uuid not null, project_id uuid not null, file_id uuid not null, cost_id uuid not null,
 analysis_id uuid, request_id uuid not null, accepted_by uuid not null references auth.users(id),
 accepted_at timestamptz not null default now(), reviewed_input jsonb not null,
 acknowledgements jsonb not null check(jsonb_typeof(acknowledgements)='object' and octet_length(acknowledgements::text)<=2048),
 primary key(organization_id,file_id), unique(organization_id,cost_id), unique(organization_id,request_id),
 foreign key(organization_id,project_id,file_id) references public.project_files(organization_id,project_id,id),
 foreign key(organization_id,project_id,cost_id) references public.project_costs(organization_id,project_id,id),
 foreign key(organization_id,project_id,file_id,analysis_id) references public.receipt_analyses(organization_id,project_id,file_id,id)
);
alter table public.project_cost_receipts enable row level security;
revoke all on public.project_cost_receipts from public,anon,authenticated;
grant select on public.project_cost_receipts to authenticated;
create policy receipt_links_read on public.project_cost_receipts for select to authenticated using (
 exists(select 1 from public.organization_memberships m where m.organization_id=project_cost_receipts.organization_id
 and m.user_id=(select auth.uid()) and m.role='owner'));

create function private.accept_receipt_cost(p_org uuid,p_project uuid,p_file uuid,p_request uuid,
 p_cost uuid,p_input jsonb,p_analysis uuid,p_ack jsonb,p_revision integer default null)
returns public.project_costs language plpgsql security definer set search_path='' as $$
declare f public.project_files; c public.project_costs; l public.project_cost_receipts;
begin
 perform private.require_site_note_owner(p_org);
 -- File first, then cost; deletion also locks the file before touching analyses.
 select * into f from public.project_files where organization_id=p_org and project_id=p_project and id=p_file for update;
 if not found then raise exception 'Receipt unavailable' using errcode='22023'; end if;
 select * into l from public.project_cost_receipts where organization_id=p_org and (file_id=p_file or request_id=p_request);
 if found then
  if l.request_id=p_request and (l.file_id<>p_file or l.cost_id<>p_cost or l.reviewed_input is distinct from p_input
   or l.analysis_id is distinct from p_analysis or l.acknowledgements is distinct from p_ack) then
   raise exception 'Request changed' using errcode='22023';
  end if;
  select * into c from public.project_costs where organization_id=p_org and project_id=p_project and id=l.cost_id;
  return c; -- Same file always resolves to the original cost, even when voided/deleted.
 end if;
 if f.state<>'ready' or f.visibility<>'owners' or f.mime_type not in ('image/jpeg','image/png','image/webp','application/pdf') then
  raise exception 'Receipt unavailable' using errcode='22023'; end if;
 if p_ack is null or p_ack->>'reviewed' is distinct from 'true' or p_ack->>'duplicates_checked' is distinct from 'true' then
  raise exception 'Review required' using errcode='22023'; end if;
 if p_analysis is not null and not exists(select 1 from public.receipt_analyses a where a.organization_id=p_org
  and a.project_id=p_project and a.file_id=p_file and a.id=p_analysis and a.status='ready' and a.expires_at>now() and a.purged_at is null) then
  raise exception 'Analysis expired' using errcode='22023'; end if;
 if p_revision is null then
  if jsonb_typeof(p_input)<>'object' or (p_input->>'amount_cents') !~ '^[0-9]{1,9}$'
   or (p_input->>'incurred_on') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Invalid cost' using errcode='22023'; end if;
  insert into public.project_costs(organization_id,project_id,id,description,category,amount_cents,incurred_on,notes)
   values(p_org,p_project,p_cost,trim(p_input->>'description'),p_input->>'category',(p_input->>'amount_cents')::bigint,
    (p_input->>'incurred_on')::date,coalesce(p_input->>'notes','')) returning * into c;
 else
  select * into c from public.project_costs where organization_id=p_org and project_id=p_project and id=p_cost for update;
  if not found or c.voided or c.revision<>p_revision then raise exception 'Cost conflict' using errcode='40001'; end if;
 end if;
 insert into public.project_cost_receipts(organization_id,project_id,file_id,cost_id,analysis_id,request_id,accepted_by,reviewed_input,acknowledgements)
 values(p_org,p_project,p_file,p_cost,p_analysis,p_request,auth.uid(),p_input,p_ack);
 return c;
end $$;
create function public.create_cost_from_receipt(p_org uuid,p_project uuid,p_file uuid,p_request uuid,p_cost uuid,p_input jsonb,p_analysis uuid,p_ack jsonb)
returns public.project_costs language sql security invoker set search_path='' as $$
 select private.accept_receipt_cost(p_org,p_project,p_file,p_request,p_cost,p_input,p_analysis,p_ack,null) $$;
create function public.attach_receipt_to_cost(p_org uuid,p_project uuid,p_file uuid,p_request uuid,p_cost uuid,p_revision integer,p_ack jsonb)
returns public.project_costs language sql security invoker set search_path='' as $$
 select private.accept_receipt_cost(p_org,p_project,p_file,p_request,p_cost,'{}',null,p_ack,p_revision) $$;

create function public.receipt_duplicate_costs(p_org uuid,p_amount bigint,p_date date,p_file uuid)
returns setof public.project_costs language sql stable security invoker set search_path='' as $$
 select c.* from public.project_costs c where c.organization_id=p_org and (
 (c.amount_cents=p_amount and c.incurred_on between p_date-3 and p_date+3)
 or exists(select 1 from public.project_cost_receipts l join public.receipt_analyses a
 on a.organization_id=l.organization_id and a.file_id=l.file_id
 where l.organization_id=c.organization_id and l.cost_id=c.id and a.source_hash is not null
 and a.source_hash in(select b.source_hash from public.receipt_analyses b where b.organization_id=p_org and b.file_id=p_file)))
 order by c.incurred_on desc,c.id limit 21 $$;
-- Operator-managed settings, entitlements and counters (no client grants).
create table private.ai_receipt_settings (
 id boolean primary key default true check (id),
 company_daily_limit integer not null default 10 check (company_daily_limit >= 0),
 global_monthly_limit integer not null default 200 check (global_monthly_limit >= 0),
 retention_days integer not null default 30 check (retention_days between 1 and 365),
 lease_seconds integer not null default 300 check (lease_seconds between 60 and 3600)
);
insert into private.ai_receipt_settings default values;
create table private.ai_receipt_entitlements (
 organization_id uuid primary key references public.organizations(id),
 enabled boolean not null default false,
 daily_limit integer check (daily_limit >= 0)
);
create table private.ai_receipt_company_usage (
 organization_id uuid not null references public.organizations(id),
 day date not null,
 used integer not null default 0 check (used >= 0),
 primary key (organization_id, day)
);
create table private.ai_receipt_global_usage (
 month date primary key check (extract(day from month) = 1),
 used integer not null default 0 check (used >= 0)
);
alter table private.ai_receipt_settings enable row level security;
alter table private.ai_receipt_entitlements enable row level security;
alter table private.ai_receipt_company_usage enable row level security;
alter table private.ai_receipt_global_usage enable row level security;
revoke all on private.ai_receipt_settings, private.ai_receipt_entitlements,
 private.ai_receipt_company_usage, private.ai_receipt_global_usage
 from public, anon, authenticated;

-- Outcomes: created, existing (same request), reused (saved result, not
-- counted), file_unavailable, unsupported_file, disabled, user_running,
-- company_daily, global_monthly. Only "created" consumes quota.
create function private.begin_receipt_analysis(
 p_org uuid, p_project uuid, p_file uuid, p_request uuid, p_prompt_version text,
 p_model text
) returns table (analysis_id uuid, outcome text)
language plpgsql security definer set search_path = '' as $$
declare
 v_user uuid := auth.uid();
 v_row public.receipt_analyses;
 v_mime text;
 v_settings private.ai_receipt_settings;
 v_enabled boolean;
 v_daily integer;
 v_day date := (now() at time zone 'Europe/Brussels')::date;
 v_month date := date_trunc('month', now() at time zone 'Europe/Brussels')::date;
 v_company_used integer;
 v_global_used integer;
begin
 perform private.require_site_note_owner(p_org);
 -- Serialize one user's starts so the running-job check cannot race.
 perform pg_advisory_xact_lock(hashtextextended('ai:' || v_user::text, 0));

 select * into v_row from public.receipt_analyses a
  where a.organization_id = p_org and a.request_id = p_request;
 if found then
  if v_row.project_id <> p_project or v_row.file_id <> p_file
   or v_row.requested_by <> v_user or v_row.prompt_version <> p_prompt_version
   or v_row.model <> p_model then
   raise exception 'Request ID reused with different arguments' using errcode = '22023';
  end if;
  return query select v_row.id, 'existing'::text; return;
 end if;

 select f.mime_type into v_mime from public.project_files f
  where f.organization_id = p_org and f.project_id = p_project and f.id = p_file
   and f.state = 'ready' and f.visibility='owners' for update;
 if not found then return query select null::uuid, 'file_unavailable'::text; return; end if;
 if v_mime not in ('image/jpeg','image/png','image/webp','application/pdf') then
  return query select null::uuid, 'unsupported_file'::text; return;
 end if;

 select e.enabled, e.daily_limit into v_enabled, v_daily
  from private.ai_receipt_entitlements e where e.organization_id = p_org;
 if not coalesce(v_enabled, false) then
  return query select null::uuid, 'disabled'::text; return;
 end if;

 select a.id into v_row.id from public.receipt_analyses a
  where a.organization_id = p_org and a.file_id = p_file and a.status = 'ready'
   and a.purged_at is null and a.expires_at > now()
   and a.prompt_version = p_prompt_version
   and a.model = p_model
  order by a.completed_at desc limit 1;
 if v_row.id is not null then
  return query select v_row.id, 'reused'::text; return;
 end if;

 if exists(select 1 from public.site_note_analyses a where a.requested_by=v_user
 and a.status in ('queued','transcribing','proposing') and a.lease_expires_at>now()) then
 return query select null::uuid,'user_running'::text; return; end if;
 select a.id into v_row.id from public.receipt_analyses a where a.organization_id=p_org and a.file_id=p_file
 and a.status in ('queued','extracting') and a.lease_expires_at>now() order by a.created_at desc limit 1;
 if found then return query select v_row.id,'existing'::text; return; end if;
 if exists (select 1 from public.receipt_analyses a
  where a.requested_by = v_user and a.status in ('queued','extracting')
   and a.lease_expires_at > now()) then
  return query select null::uuid, 'user_running'::text; return;
 end if;

 select * into v_settings from private.ai_receipt_settings;
 -- Lock order: global counter, then company counter.
 insert into private.ai_receipt_global_usage(month) values (v_month) on conflict do nothing;
 select g.used into v_global_used from private.ai_receipt_global_usage g
  where g.month = v_month for update;
 insert into private.ai_receipt_company_usage(organization_id, day)
  values (p_org, v_day) on conflict do nothing;
 select c.used into v_company_used from private.ai_receipt_company_usage c
  where c.organization_id = p_org and c.day = v_day for update;
 if v_company_used >= coalesce(v_daily, v_settings.company_daily_limit) then
  return query select null::uuid, 'company_daily'::text; return;
 end if;
 if v_global_used >= v_settings.global_monthly_limit then
  return query select null::uuid, 'global_monthly'::text; return;
 end if;
 update private.ai_receipt_global_usage set used = used + 1 where month = v_month;
 update private.ai_receipt_company_usage set used = used + 1
  where organization_id = p_org and day = v_day;

 insert into public.receipt_analyses (organization_id, project_id, file_id, request_id,
  requested_by, model, prompt_version, lease_expires_at)
 values (p_org, p_project, p_file, p_request, v_user, p_model, p_prompt_version, now() + make_interval(secs => v_settings.lease_seconds))
 returning id into v_row.id;
 return query select v_row.id, 'created'::text;
end $$;

create function private.advance_receipt_analysis(p_org uuid,p_id uuid,p_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform private.require_site_note_owner(p_org);
 update public.receipt_analyses set status='extracting',source_hash=p_hash
 where organization_id=p_org and id=p_id and requested_by=auth.uid() and status='queued' and lease_expires_at>now() and purged_at is null;
 return found;
end $$;
create function private.complete_receipt_analysis(p_org uuid,p_id uuid,p_result jsonb,p_usage jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_file uuid;
begin
 perform private.require_site_note_owner(p_org);
 select file_id into v_file from public.receipt_analyses where organization_id=p_org and id=p_id;
 perform 1 from public.project_files where organization_id=p_org and id=v_file and state='ready' and visibility='owners' for share;
 if not found then return false; end if;
 update public.receipt_analyses set status='ready',result=p_result,usage=p_usage,completed_at=now(),expires_at=now()+interval '30 days'
 where organization_id=p_org and id=p_id and requested_by=auth.uid() and status='extracting' and lease_expires_at>now() and purged_at is null;
 return found;
end $$;

create function private.fail_receipt_analysis(p_org uuid, p_id uuid, p_reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_retention integer;
begin
 perform private.require_site_note_owner(p_org);
 select retention_days into v_retention from private.ai_receipt_settings;
 update public.receipt_analyses a
  set status = 'failed', failure_reason = p_reason, completed_at = now(),
   expires_at = now() + make_interval(days => v_retention)
  where a.organization_id = p_org and a.id = p_id and a.requested_by = auth.uid()
   and a.status in ('queued','extracting');
 return found;
end $$;

create function private.receipt_ai_status(p_org uuid)
returns table (enabled boolean, remaining integer)
language plpgsql stable security definer set search_path = '' as $$
declare
 v_settings private.ai_receipt_settings;
 v_enabled boolean; v_daily integer; v_company integer; v_global integer;
begin
 perform private.require_site_note_owner(p_org);
 select * into v_settings from private.ai_receipt_settings;
 select e.enabled, e.daily_limit into v_enabled, v_daily
  from private.ai_receipt_entitlements e where e.organization_id = p_org;
 select coalesce(max(c.used), 0) into v_company from private.ai_receipt_company_usage c
  where c.organization_id = p_org and c.day = (now() at time zone 'Europe/Brussels')::date;
 select coalesce(max(g.used), 0) into v_global from private.ai_receipt_global_usage g
  where g.month = date_trunc('month', now() at time zone 'Europe/Brussels')::date;
 return query select coalesce(v_enabled, false), greatest(0, least(
  coalesce(v_daily, v_settings.company_daily_limit) - v_company,
  v_settings.global_monthly_limit - v_global));
end $$;

create or replace function private.begin_site_note_analysis(
 p_org uuid, p_project uuid, p_file uuid, p_request uuid, p_prompt_version text,
 p_transcription_model text, p_proposal_model text
) returns table (analysis_id uuid, outcome text)
language plpgsql security definer set search_path = '' as $$
declare
 v_user uuid := auth.uid();
 v_row public.site_note_analyses;
 v_mime text;
 v_settings private.ai_site_note_settings;
 v_enabled boolean;
 v_daily integer;
 v_day date := (now() at time zone 'Europe/Brussels')::date;
 v_month date := date_trunc('month', now() at time zone 'Europe/Brussels')::date;
 v_company_used integer;
 v_global_used integer;
begin
 perform private.require_site_note_owner(p_org);
 -- Serialize one user's starts so the running-job check cannot race.
 perform pg_advisory_xact_lock(hashtextextended('ai:' || v_user::text, 0));

 select * into v_row from public.site_note_analyses a
  where a.organization_id = p_org and a.request_id = p_request;
 if found then
  if v_row.project_id <> p_project or v_row.file_id <> p_file
   or v_row.requested_by <> v_user or v_row.prompt_version <> p_prompt_version
   or v_row.transcription_model <> p_transcription_model
   or v_row.proposal_model <> p_proposal_model then
   raise exception 'Request ID reused with different arguments' using errcode = '22023';
  end if;
  return query select v_row.id, 'existing'::text; return;
 end if;

 select f.mime_type into v_mime from public.project_files f
  where f.organization_id = p_org and f.project_id = p_project and f.id = p_file
   and f.state = 'ready';
 if not found then return query select null::uuid, 'file_unavailable'::text; return; end if;
 if v_mime not in ('audio/webm','audio/mp4') then
  return query select null::uuid, 'unsupported_audio'::text; return;
 end if;

 select e.enabled, e.daily_limit into v_enabled, v_daily
  from private.ai_site_note_entitlements e where e.organization_id = p_org;
 if not coalesce(v_enabled, false) then
  return query select null::uuid, 'disabled'::text; return;
 end if;

 select a.id into v_row.id from public.site_note_analyses a
  where a.organization_id = p_org and a.file_id = p_file and a.status = 'ready'
   and a.purged_at is null and a.expires_at > now()
   and a.prompt_version = p_prompt_version
   and a.transcription_model = p_transcription_model
   and a.proposal_model = p_proposal_model
  order by a.completed_at desc limit 1;
 if v_row.id is not null then
  return query select v_row.id, 'reused'::text; return;
 end if;

 if exists(select 1 from public.receipt_analyses a where a.requested_by=v_user
 and a.status in ('queued','extracting') and a.lease_expires_at>now()) then
 return query select null::uuid,'user_running'::text; return; end if;
 if exists (select 1 from public.site_note_analyses a
  where a.requested_by = v_user and a.status in ('queued','transcribing','proposing')
   and a.lease_expires_at > now()) then
  return query select null::uuid, 'user_running'::text; return;
 end if;

 select * into v_settings from private.ai_site_note_settings;
 -- Lock order: global counter, then company counter.
 insert into private.ai_site_note_global_usage(month) values (v_month) on conflict do nothing;
 select g.used into v_global_used from private.ai_site_note_global_usage g
  where g.month = v_month for update;
 insert into private.ai_site_note_company_usage(organization_id, day)
  values (p_org, v_day) on conflict do nothing;
 select c.used into v_company_used from private.ai_site_note_company_usage c
  where c.organization_id = p_org and c.day = v_day for update;
 if v_company_used >= coalesce(v_daily, v_settings.company_daily_limit) then
  return query select null::uuid, 'company_daily'::text; return;
 end if;
 if v_global_used >= v_settings.global_monthly_limit then
  return query select null::uuid, 'global_monthly'::text; return;
 end if;
 update private.ai_site_note_global_usage set used = used + 1 where month = v_month;
 update private.ai_site_note_company_usage set used = used + 1
  where organization_id = p_org and day = v_day;

 insert into public.site_note_analyses (organization_id, project_id, file_id, request_id,
  requested_by, transcription_model, proposal_model, prompt_version, lease_expires_at)
 values (p_org, p_project, p_file, p_request, v_user, p_transcription_model,
  p_proposal_model, p_prompt_version, now() + make_interval(secs => v_settings.lease_seconds))
 returning id into v_row.id;
 return query select v_row.id, 'created'::text;
end $$;


create function public.begin_receipt_analysis(p_org uuid,p_project uuid,p_file uuid,p_request uuid,p_prompt_version text,p_model text)
returns table(analysis_id uuid,outcome text) language sql security invoker set search_path='' as $$
 select * from private.begin_receipt_analysis(p_org,p_project,p_file,p_request,p_prompt_version,p_model) $$;
create function public.advance_receipt_analysis(p_org uuid,p_id uuid,p_hash text) returns boolean language sql security invoker set search_path='' as $$
 select private.advance_receipt_analysis(p_org,p_id,p_hash) $$;
create function public.complete_receipt_analysis(p_org uuid,p_id uuid,p_result jsonb,p_usage jsonb) returns boolean language sql security invoker set search_path='' as $$
 select private.complete_receipt_analysis(p_org,p_id,p_result,p_usage) $$;
create function public.fail_receipt_analysis(p_org uuid,p_id uuid,p_reason text) returns boolean language sql security invoker set search_path='' as $$
 select private.fail_receipt_analysis(p_org,p_id,p_reason) $$;
create function public.receipt_ai_status(p_org uuid) returns table(enabled boolean,remaining integer) language sql stable security invoker set search_path='' as $$
 select * from private.receipt_ai_status(p_org) $$;

do $$ declare sig text; s text; begin
 foreach s in array array['public','private'] loop
  foreach sig in array array['restrict_receipt(uuid,uuid,uuid)',
   'begin_receipt_analysis(uuid,uuid,uuid,uuid,text,text)', 'advance_receipt_analysis(uuid,uuid,text)',
   'complete_receipt_analysis(uuid,uuid,jsonb,jsonb)', 'fail_receipt_analysis(uuid,uuid,text)', 'receipt_ai_status(uuid)'] loop
   execute 'revoke all on function '||s||'.'||sig||' from public,anon,authenticated';
   execute 'grant execute on function '||s||'.'||sig||' to authenticated';
  end loop;
 end loop;
 foreach sig in array array['private.accept_receipt_cost(uuid,uuid,uuid,uuid,uuid,jsonb,uuid,jsonb,integer)',
 'public.create_cost_from_receipt(uuid,uuid,uuid,uuid,uuid,jsonb,uuid,jsonb)',
 'public.attach_receipt_to_cost(uuid,uuid,uuid,uuid,uuid,integer,jsonb)',
 'public.receipt_duplicate_costs(uuid,bigint,date,uuid)'] loop
 execute 'revoke all on function '||sig||' from public,anon,authenticated';
 execute 'grant execute on function '||sig||' to authenticated';
 end loop;
end $$;

create function private.purge_receipt_for_file() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.receipt_analyses set result=null,purged_at=now(),
 status=case when status in ('queued','extracting') then 'failed' else status end,
 failure_reason=case when status in ('queued','extracting') then 'file_unavailable' else failure_reason end
 where organization_id=new.organization_id and file_id=new.id and purged_at is null;
 return new;
end $$;
revoke all on function private.purge_receipt_for_file() from public,anon,authenticated;
create trigger project_file_purge_receipt after update of state on public.project_files for each row
 when(new.state='deleting' and old.state is distinct from 'deleting') execute function private.purge_receipt_for_file();
create function private.purge_expired_receipts() returns void language plpgsql security definer set search_path='' as $$
begin
 update public.receipt_analyses set status='failed',failure_reason='lease_expired',completed_at=now(),expires_at=now()+interval '30 days'
 where status in ('queued','extracting') and lease_expires_at<=now();
 update public.receipt_analyses set result=null,purged_at=now() where expires_at<=now() and purged_at is null;
end $$;
revoke all on function private.purge_expired_receipts() from public,anon,authenticated;
select cron.schedule('purge-receipt-analyses','27 3 * * *','select private.purge_expired_receipts()');
