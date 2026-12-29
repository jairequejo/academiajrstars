begin;
create or replace function pg_temp.audit_fail_only_fixture()
returns trigger language plpgsql as $$
begin
 if new.student_id::text=current_setting('jr.audit_test_student',true) and (
  tg_table_name='credit_movements' or current_setting('jr.audit_force_all',true)='1'
  or exists(select 1 from public.mensualidades where student_id=new.student_id)
 ) then raise exception 'Synthetic write failure' using errcode='23514'; end if;
 return new;
end; $$;
create trigger audit_fixture_payment_failure before insert on public.mensualidades for each row execute function pg_temp.audit_fail_only_fixture();
create trigger audit_fixture_credit_failure before insert on public.credit_movements for each row execute function pg_temp.audit_fail_only_fixture();
do $test$
declare v_admin uuid; v_sid uuid; v_debt uuid; v_req uuid:=gen_random_uuid();
v_today date:=(now() at time zone 'America/Lima')::date; v_count integer; v_num numeric; v_date date;
begin
 select user_id into v_admin from private.admin_users limit 1;
 perform set_config('request.jwt.claim.sub',v_admin::text,true);
 insert into public.students(full_name,is_active,valid_until,batido_credits) values('QA AUDIT failure rollback only',true,v_today,2) returning id into v_sid;
 perform set_config('jr.audit_test_student',v_sid::text,true);
 begin perform public.admin_registrar_mensualidad(v_sid,2,80,'Yape',v_today,v_req); raise exception 'FAIL expected second-receipt failure'; exception when check_violation then null; end;
 select count(*) into v_count from public.mensualidades where student_id=v_sid;
 select valid_until into v_date from public.students where id=v_sid;
 if v_count<>0 or v_date<>v_today then raise exception 'FAIL partial monthly payment'; end if;
 if exists(select 1 from private.admin_operation_requests where actor_id=v_admin and request_id=v_req) then raise exception 'FAIL cached failed payment'; end if;
 begin perform public.admin_caja_canjear_batido(v_sid,'Verde',gen_random_uuid()); raise exception 'FAIL expected ledger failure'; exception when check_violation then null; end;
 select batido_credits into v_num from public.students where id=v_sid;
 if v_num<>2 then raise exception 'FAIL credit deducted without ledger'; end if;
 insert into public.student_debts(student_id,concept,total_amount,paid_amount) values(v_sid,'QA AUDIT rollback',50,0) returning id into v_debt;
 perform set_config('jr.audit_force_all','1',true);
 begin perform public.admin_abonar_deuda(v_debt,20,'Yape',true,null,0,gen_random_uuid()); raise exception 'FAIL expected receipt failure'; exception when check_violation then null; end;
 select paid_amount into v_num from public.student_debts where id=v_debt;
 if v_num<>0 then raise exception 'FAIL debt changed without receipt'; end if;
end; $test$;
select 'PASS injected write failures roll back validity, receipts, debt, credit balance and request cache together' as verification;
rollback;
