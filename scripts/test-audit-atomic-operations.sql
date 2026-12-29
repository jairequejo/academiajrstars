begin;

do $test$
declare
 v_admin uuid; v_sid uuid; v_debt uuid; v_req uuid:=gen_random_uuid(); v_canje uuid:=gen_random_uuid();
 v_today date:=(now() at time zone 'America/Lima')::date;
 v_base date:=make_date(extract(year from now())::integer+1,1,31);
 v_json jsonb; v_balance integer; v_count integer; v_sum numeric;
begin
 -- Anonymous and non-admin requests must fail before any operation.
 begin perform public.admin_caja_consultar_atleta('test'); raise exception 'FAIL anonymous lookup'; exception when insufficient_privilege then null; end;
 select user_id into v_admin from private.admin_users limit 1;
 if v_admin is null then raise exception 'No admin available for rollback-only fixture'; end if;
 perform set_config('request.jwt.claim.sub',v_admin::text,true);
 insert into public.students(full_name,is_active,valid_until,batido_credits,horario) values('QA AUDIT rollback only',true,v_base,2,'LMV') returning id into v_sid;
 insert into public.credentials(student_id,code,is_active) values(v_sid,'JRS:audit-fixture:20990101:demo:signature',true);
 if exists(select 1 from private.resolve_credential('JRS:audit-fixture:20990101:demo:tampered')) then raise exception 'FAIL altered JRS accepted'; end if;
 if not exists(select 1 from private.resolve_credential('JRS:audit-fixture:20990101:demo:signature')) then raise exception 'FAIL exact credential rejected'; end if;
 v_json:=public.portal_lookup('JRS:audit-fixture:20990101:demo:signature');
 if v_json->'student' ? 'id' then raise exception 'FAIL portal leaks internal student id'; end if;
 v_json:=public.admin_registrar_mensualidad(v_sid,2,100.01,'Yape',v_base,v_req);
 if (v_json->>'valid_until')::date<>(v_base+interval '1 month'+interval '1 month')::date then raise exception 'FAIL end of month'; end if;
 select sum(monto),count(*) into v_sum,v_count from public.mensualidades where student_id=v_sid;
 if v_sum<>100.01 or v_count<>2 then raise exception 'FAIL receipts do not sum to total'; end if;
 perform public.admin_registrar_mensualidad(v_sid,2,100.01,'Yape',v_base,v_req);
 select count(*) into v_count from public.mensualidades where student_id=v_sid;
 if v_count<>2 then raise exception 'FAIL repeated charge'; end if;
 begin perform public.admin_registrar_mensualidad(v_sid,2,100.02,'Yape',v_base,v_req); raise exception 'FAIL reused key'; exception when invalid_parameter_value then null; end;
 begin perform public.admin_registrar_mensualidad(v_sid,1,50,'Yape',v_base,gen_random_uuid()); raise exception 'FAIL stale validity'; exception when serialization_failure then null; end;
 begin perform public.admin_registrar_mensualidad(v_sid,1,'NaN'::numeric,'Yape',v_base,gen_random_uuid()); raise exception 'FAIL NaN'; exception when invalid_parameter_value then null; end;
 insert into public.student_debts(student_id,concept,total_amount,paid_amount) values(v_sid,'QA rollback debt',50,0) returning id into v_debt;
 v_req:=gen_random_uuid();
 v_json:=public.admin_abonar_deuda(v_debt,20,'Efectivo',true,'QA test',0,v_req);
 if (v_json->>'remaining_amount')::numeric<>30 or (v_json->>'settled')::boolean then raise exception 'FAIL partial debt'; end if;
 perform public.admin_abonar_deuda(v_debt,20,'Efectivo',true,'QA test',0,v_req);
 select count(*) into v_count from public.mensualidades where student_id=v_sid;
 if v_count<>3 then raise exception 'FAIL duplicate debt receipt'; end if;
 begin perform public.admin_abonar_deuda(v_debt,31,'Efectivo',true,null,20,gen_random_uuid()); raise exception 'FAIL overpayment'; exception when invalid_parameter_value then null; end;
 begin perform public.admin_abonar_deuda(v_debt,10,'Efectivo',true,null,0,gen_random_uuid()); raise exception 'FAIL stale debt'; exception when serialization_failure then null; end;
 v_json:=public.admin_abonar_deuda(v_debt,30,'Plin',false,null,20,gen_random_uuid());
 if not (v_json->>'settled')::boolean then raise exception 'FAIL settlement'; end if;
 v_json:=public.admin_caja_canjear_batido(v_sid,'Fresa',v_canje);
 if (v_json->>'balance')::integer<>1 then raise exception 'FAIL credit balance'; end if;
 perform public.admin_caja_canjear_batido(v_sid,'Fresa',v_canje);
 select count(*) into v_count from public.credit_movements where student_id=v_sid;
 if v_count<>1 then raise exception 'FAIL duplicate consumption'; end if;
 begin perform public.admin_caja_canjear_batido(v_sid,'Proteína',gen_random_uuid()); raise exception 'FAIL unsupported product'; exception when invalid_parameter_value then null; end;
 perform public.admin_caja_canjear_batido(v_sid,'Verde',gen_random_uuid());
 begin perform public.admin_caja_canjear_batido(v_sid,'Fresa',gen_random_uuid()); raise exception 'FAIL negative credits'; exception when invalid_parameter_value then null; end;
 v_json:=public.admin_marcar_asistencia('JRS:audit-fixture:20990101:demo:signature');
 if v_json->>'status'<>'ok' then raise exception 'FAIL attendance'; end if;
 v_json:=public.admin_marcar_asistencia('JRS:audit-fixture:20990101:demo:signature');
 if v_json->>'status'<>'duplicado' then raise exception 'FAIL attendance dedup'; end if;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 begin perform public.admin_caja_canjear_batido(v_sid,'Fresa',gen_random_uuid()); raise exception 'FAIL nonadmin write'; exception when insufficient_privilege then null; end;
end; $test$;
select 'PASS auth, exact credentials, month clamp, receipt totals, retries, optimistic locks, debts, credit ledger and today scan' as verification;
rollback;
begin;

do $anchor$
declare sid uuid; admin_uid uuid; previous date:=(now() at time zone 'America/Lima')::date-40; result jsonb;
begin
select user_id into admin_uid from private.admin_users limit 1;perform set_config('request.jwt.claim.sub',admin_uid::text,true);
insert into public.students(full_name,is_active,valid_until) values('QA AUDIT billing anchor rollback',true,previous) returning id into sid;
result:=public.admin_registrar_mensualidad(sid,1,80,'Yape',previous,gen_random_uuid());
if (result->>'valid_until')::date<>(previous+interval '1 month')::date then raise exception 'FAIL changed billing anchor'; end if;
end; $anchor$;
select 'PASS overdue billing anchor retained' as verification;
rollback;
