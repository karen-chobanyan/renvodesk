begin;
insert into auth.users(id,email,email_confirmed_at,is_anonymous) values
('11111111-1111-4111-8111-111111111111','receipt-owner@example.test',now(),false),
('22222222-2222-4222-8222-222222222222','receipt-member@example.test',now(),false),
('33333333-3333-4333-8333-333333333333','receipt-outsider@example.test',now(),false);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
select set_config('test.org',public.create_organization('Receipt tests','BE',gen_random_uuid())::text,true);
insert into public.projects(organization_id,id,name,client_name,city) values(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','Receipt site','Synthetic','Brussels');
insert into public.project_files(organization_id,project_id,id,original_name,mime_type,size_bytes,visibility)
values(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd','receipt.pdf','application/pdf',100,'project');
select set_config('test.key',(select object_key from public.project_files where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd'),true);
insert into storage.objects(bucket_id,name,metadata) values('project-files',current_setting('test.key'),'{"size":100,"mimetype":"application/pdf"}');
update public.project_files set state='ready' where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
select public.restrict_receipt(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd');
select set_config('test.input','{"description":"Paint","category":"materials","amount_cents":1234,"incurred_on":"2026-10-19","notes":""}',true);

-- Operator opt-in is deliberately unavailable to browser roles.
do $$ begin
 if (select outcome from public.begin_receipt_analysis(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),'0123456789ab','fixture')) <> 'disabled' then raise exception 'Default not disabled';end if;
 begin insert into public.receipt_analyses(organization_id) values(current_setting('test.org')::uuid);raise exception 'Direct analysis write';exception when insufficient_privilege then null;end;
end $$;
reset role;
insert into private.ai_receipt_entitlements(organization_id,enabled,daily_limit) values(current_setting('test.org')::uuid,true,1);
set local role authenticated;
select set_config('test.request',gen_random_uuid()::text,true);
select set_config('test.analysis',(select analysis_id::text from public.begin_receipt_analysis(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',current_setting('test.request')::uuid,'0123456789ab','fixture')),true);
do $$ begin
 if (select outcome from public.begin_receipt_analysis(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',current_setting('test.request')::uuid,'0123456789ab','fixture')) <> 'existing' then raise exception 'Job replay';end if;
 if (select outcome from public.begin_receipt_analysis(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),'0123456789ab','fixture')) <> 'existing' then raise exception 'Same file active duplicate';end if;
 if not public.advance_receipt_analysis(current_setting('test.org')::uuid,current_setting('test.analysis')::uuid,repeat('a',64)) then raise exception 'Advance';end if;
 if not public.complete_receipt_analysis(current_setting('test.org')::uuid,current_setting('test.analysis')::uuid,'{"supplier":"synthetic"}','{}') then raise exception 'Complete';end if;
 if (select outcome from public.begin_receipt_analysis(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),'0123456789ab','fixture')) <> 'reused' then raise exception 'Ready reuse';end if;
 if (select remaining from public.receipt_ai_status(current_setting('test.org')::uuid)) <> 0 then raise exception 'Quota bypass';end if;
 if (select outcome from public.begin_receipt_analysis(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),'abcdefabcdef','fixture')) <> 'company_daily' then raise exception 'Quota ignored';end if;
end $$;
-- Attach is revision-safe and cannot rewrite any financial field.
insert into public.project_costs(organization_id,project_id,id,description,category,amount_cents,incurred_on,notes)
values(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','Original cost','materials',1234,'2026-10-19','');
do $$ declare c public.project_costs; begin
 begin perform public.attach_receipt_to_cost(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',2,'{"reviewed":true,"duplicates_checked":true}');raise exception 'Stale attach';exception when serialization_failure then null;end;
 if exists(select 1 from public.project_cost_receipts) then raise exception 'Partial stale attachment';end if;
 select * into c from public.attach_receipt_to_cost(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',1,'{"reviewed":true,"duplicates_checked":true}');
 if c.amount_cents<>1234 or c.description<>'Original cost' or c.revision<>1 then raise exception 'Attach changed cost';end if;
end $$;
-- Expired content is hidden even before scheduled cleanup; fingerprints persist.
reset role;
update public.receipt_analyses set expires_at=now()-interval '1 second' where id=current_setting('test.analysis')::uuid;
set local role authenticated;
do $$ begin
 if exists(select 1 from public.receipt_analyses) then raise exception 'Expired content visible';end if;
 if not exists(select 1 from public.receipt_fingerprints) then raise exception 'Fingerprint lost';end if;
end $$;
reset role;
select private.purge_expired_receipts();
do $$ begin
 if exists(select 1 from public.receipt_analyses where id=current_setting('test.analysis')::uuid and (result is not null or purged_at is null)) then raise exception 'Purge incomplete';end if;
end $$;
-- Start another attempt, then delete the source: no late completion or new cost.
update private.ai_receipt_entitlements set daily_limit=2 where organization_id=current_setting('test.org')::uuid;
set local role authenticated;
select set_config('test.analysis2',(select analysis_id::text from public.begin_receipt_analysis(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),'0123456789ab','fixture')),true);
select public.advance_receipt_analysis(current_setting('test.org')::uuid,current_setting('test.analysis2')::uuid,repeat('a',64));
update public.project_files set state='deleting' where id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
do $$ declare c public.project_costs; begin
 if public.complete_receipt_analysis(current_setting('test.org')::uuid,current_setting('test.analysis2')::uuid,'{"supplier":"late"}','{}') then raise exception 'Late result accepted';end if;
 if not exists(select 1 from public.project_cost_receipts) or not exists(select 1 from public.project_costs) then raise exception 'Deleted financial record';end if;
 if exists(select 1 from public.receipt_analyses where result is not null or purged_at is null) then raise exception 'Source deletion retained content';end if;
 select * into c from public.create_cost_from_receipt(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),gen_random_uuid(),current_setting('test.input')::jsonb,null,'{"reviewed":true,"duplicates_checked":true}');
 if c.id<>'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' then raise exception 'Deleted source reposted';end if;
end $$;
reset role;
select 'PASS: disabled defaults, job replay/reuse, durable quotas, direct-write denial, stale attach, immutable cost, expiry, deletion purge, late completion and retained link' as result;
rollback;
