-- Fingerprints outlive transient AI content, but remain owner-only project data.
create table public.receipt_fingerprints (
 organization_id uuid not null, project_id uuid not null, file_id uuid not null,
 sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),
 primary key(organization_id,file_id),
 foreign key(organization_id,project_id,file_id) references public.project_files(organization_id,project_id,id)
);
create index receipt_fingerprint_lookup on public.receipt_fingerprints(organization_id,sha256);
alter table public.receipt_fingerprints enable row level security;
revoke all on public.receipt_fingerprints from public,anon,authenticated;
grant select on public.receipt_fingerprints to authenticated;
create policy receipt_fingerprints_read on public.receipt_fingerprints for select to authenticated using (
 exists(select 1 from public.organization_memberships m where m.organization_id=receipt_fingerprints.organization_id and m.user_id=(select auth.uid()) and m.role='owner'));
create or replace function private.advance_receipt_analysis(p_org uuid,p_id uuid,p_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
declare a public.receipt_analyses;
begin
 perform private.require_site_note_owner(p_org);
 select * into a from public.receipt_analyses where organization_id=p_org and id=p_id;
 if not found then return false;end if;
 perform 1 from public.project_files where organization_id=p_org and id=a.file_id and state='ready' and visibility='owners' for share;
 if not found then return false;end if;
 update public.receipt_analyses set status='extracting',source_hash=p_hash
 where organization_id=p_org and id=p_id and requested_by=auth.uid() and status='queued' and lease_expires_at>now() and purged_at is null;
 if not found then return false;end if;
 insert into public.receipt_fingerprints(organization_id,project_id,file_id,sha256) values(p_org,a.project_id,a.file_id,p_hash) on conflict do nothing;
 if exists(select 1 from public.receipt_fingerprints where organization_id=p_org and file_id=a.file_id and sha256<>p_hash) then
 raise exception 'Immutable source changed' using errcode='22023';end if;
 return true;
end $$;
create or replace function public.receipt_duplicate_costs(p_org uuid,p_amount bigint,p_date date,p_file uuid)
returns setof public.project_costs language sql stable security invoker set search_path='' as $$
 select c.* from public.project_costs c where c.organization_id=p_org and (
 (c.amount_cents=p_amount and c.incurred_on between p_date-3 and p_date+3)
 or exists(select 1 from public.project_cost_receipts l join public.receipt_fingerprints a
 on a.organization_id=l.organization_id and a.file_id=l.file_id
 where l.organization_id=c.organization_id and l.cost_id=c.id
 and a.sha256 in(select b.sha256 from public.receipt_fingerprints b where b.organization_id=p_org and b.file_id=p_file)))
 order by c.incurred_on desc,c.id limit 21 $$;
create or replace function private.accept_receipt_cost(p_org uuid,p_project uuid,p_file uuid,p_request uuid,
 p_cost uuid,p_input jsonb,p_analysis uuid,p_ack jsonb,p_revision integer default null)
returns public.project_costs language plpgsql security definer set search_path='' as $$
declare f public.project_files; c public.project_costs; l public.project_cost_receipts;
begin
 perform private.require_site_note_owner(p_org);
 -- File first, then cost; deletion also locks the file before touching analyses.
 select * into f from public.project_files where organization_id=p_org and project_id=p_project and id=p_file for update;
 if not found then raise exception 'Receipt unavailable' using errcode='22023'; end if;
 if exists(select 1 from public.project_cost_receipts where organization_id=p_org and request_id=p_request and file_id<>p_file) then
 raise exception 'Request changed' using errcode='22023';end if;
 select * into l from public.project_cost_receipts where organization_id=p_org and file_id=p_file;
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
