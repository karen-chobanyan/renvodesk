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
select public.create_cost_from_receipt(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',current_setting('test.input')::jsonb,null,'{"reviewed":true,"duplicates_checked":true}');
do $$ declare c public.project_costs; begin
 select * into c from public.create_cost_from_receipt(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',current_setting('test.input')::jsonb,null,'{"reviewed":true,"duplicates_checked":true}');
 if c.amount_cents<>1234 or (select count(*) from public.project_cost_receipts)<>1 then raise exception 'Replay failed';end if;
 begin perform public.create_cost_from_receipt(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','{}',null,'{"reviewed":true,"duplicates_checked":true}');raise exception 'Changed replay accepted';exception when invalid_parameter_value then null;end;
 update public.project_costs set voided=true,revision=2 where id=c.id;
 select * into c from public.create_cost_from_receipt(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),gen_random_uuid(),current_setting('test.input')::jsonb,null,'{"reviewed":true,"duplicates_checked":true}');
 if not c.voided or (select count(*) from public.project_costs)<>1 then raise exception 'Receipt reused after void';end if;
 if (select total from public.project_cost_summary(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc'))<>'0' then raise exception 'Voided total';end if;
 begin update public.project_files set visibility='project';raise exception 'Privacy reversed';exception when insufficient_privilege then null;end;
 begin delete from public.project_cost_receipts;raise exception 'Link deletion allowed';exception when insufficient_privilege then null;end;
end $$;

-- Cross-project attempts cannot create a cost, even inside the same company.
insert into public.projects(organization_id,id,name,client_name,city) values(current_setting('test.org')::uuid,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Other site','Synthetic','Brussels');
do $$ begin
 begin perform public.create_cost_from_receipt(current_setting('test.org')::uuid,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),gen_random_uuid(),current_setting('test.input')::jsonb,null,'{"reviewed":true,"duplicates_checked":true}');raise exception 'Wrong project accepted';exception when invalid_parameter_value then null;end;
end $$;
insert into public.project_files(organization_id,project_id,id,original_name,mime_type,size_bytes,visibility)
values(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','receipt-2.pdf','application/pdf',100,'owners');
insert into storage.objects(bucket_id,name,metadata) select 'project-files',object_key,'{"size":100,"mimetype":"application/pdf"}'::jsonb from public.project_files where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
update public.project_files set state='ready' where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
do $$ begin
 -- The association constraint fails AFTER inserting a valid cost. Both the cost
 -- and its trigger-generated journal event must roll back with the failed link.
 begin perform public.create_cost_from_receipt(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',gen_random_uuid(),gen_random_uuid(),current_setting('test.input')::jsonb,null,jsonb_build_object('reviewed',true,'duplicates_checked',true,'reason',repeat('x',3000)));raise exception 'Oversized audit accepted';exception when check_violation then null;end;
 if (select count(*) from public.project_costs)<>1 or (select count(*) from public.project_cost_receipts)<>1 then raise exception 'Partial financial write';end if;
end $$;
reset role;
insert into public.organization_memberships(organization_id,user_id,role) values(current_setting('test.org')::uuid,'22222222-2222-4222-8222-222222222222','member');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
do $$ begin
 if exists(select 1 from public.project_files) or exists(select 1 from public.project_cost_receipts) or exists(select 1 from public.project_costs) then raise exception 'Member privacy leak';end if;
 if exists(select 1 from storage.objects where name=current_setting('test.key')) then raise exception 'Member Storage leak';end if;
 if exists(select 1 from public.project_activity where entity_type='file') then raise exception 'Historical activity leak';end if;
 begin perform public.restrict_receipt(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd');raise exception 'Member mutation';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',true);
do $$ begin
 if exists(select 1 from public.project_files) or exists(select 1 from public.project_cost_receipts) then raise exception 'Cross-company leak';end if;
 begin perform public.create_cost_from_receipt(current_setting('test.org')::uuid,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),gen_random_uuid(),current_setting('test.input')::jsonb,null,'{"reviewed":true,"duplicates_checked":true}');raise exception 'Outsider write';exception when insufficient_privilege then null;end;
end $$;
set local role anon;
do $$ begin
 begin perform * from public.receipt_analyses;raise exception 'Anon read';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: owner-only metadata, Storage and historical activity; atomic links; retries; immutable association after void; tenant and role denial' as result;
rollback;
