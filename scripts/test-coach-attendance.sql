begin;

do $test$
declare
 t text := 'synthetic-coach-' || gen_random_uuid()::text;
 coach uuid; student uuid; today date := (now() at time zone 'America/Lima')::date;
 result jsonb; c integer; admin_uid uuid;
begin
 insert into public.entrenadores(nombre,token_hash,is_active) values('QA rollback coach',encode(extensions.digest(convert_to(t,'UTF8'),'sha256'),'hex'),true) returning id into coach;
 insert into public.students(full_name,is_active,horario,valid_until) values('QA rollback student',true,'LMV',today-15) returning id into student;
 begin perform public.entrenador_marcar_asistencia('invalid',student); raise exception 'FAIL invalid token accepted'; exception when insufficient_privilege then null; end;
 begin perform public.entrenador_historial_asistencia('invalid',student); raise exception 'FAIL invalid history token accepted'; exception when insufficient_privilege then null; end;
 begin perform public.entrenador_marcar_asistencia(t,student,null,today-1,'manual'); raise exception 'FAIL yesterday accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.entrenador_marcar_asistencia(t,student,null,today+1,'manual'); raise exception 'FAIL tomorrow accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.entrenador_quitar_asistencia(t,student,today-1); raise exception 'FAIL yesterday undo accepted'; exception when invalid_parameter_value then null; end;
 result:=public.entrenador_marcar_asistencia(t,student,null,today,'manual');
 if result->>'status'<>'ok' or (result->>'admin_notified')::boolean then raise exception 'FAIL 15-day grace'; end if;
 perform public.entrenador_quitar_asistencia(t,student,today);
 update public.students set valid_until=today-16 where id=student;
 result:=public.entrenador_marcar_asistencia(t,student,null,today,'manual');
 if not (result->>'admin_notified')::boolean then raise exception 'FAIL missing admin notification'; end if;
 result:=public.entrenador_marcar_asistencia(t,student,null,today,'manual');
 if result->>'status'<>'duplicado' then raise exception 'FAIL duplicate'; end if;
 select count(*) into c from private.coach_attendance_alerts where student_id=student;
 if c<>1 then raise exception 'FAIL alert duplicate'; end if;
 select count(*) into c from public.attendance where student_id=student;
 if c<>1 then raise exception 'FAIL attendance duplicate'; end if;
 begin perform public.admin_alertas_asistencia(); raise exception 'FAIL admin gate'; exception when insufficient_privilege then null; end;
 select user_id into admin_uid from private.admin_users limit 1;
 if admin_uid is null then raise exception 'FAIL no existing admin for validation'; end if;
 perform set_config('request.jwt.claim.sub',admin_uid::text,true);
 result:=public.admin_alertas_asistencia();
 if not exists(select 1 from jsonb_array_elements(result) a where a->>'student_id'=student::text) then raise exception 'FAIL admin cannot see alert'; end if;
 perform public.admin_revisar_alerta_asistencia((select id from private.coach_attendance_alerts where student_id=student));
 if exists(select 1 from jsonb_array_elements(public.admin_alertas_asistencia()) a where a->>'student_id'=student::text) then raise exception 'FAIL acknowledgement'; end if;
 perform public.entrenador_quitar_asistencia(t,student,today);
 if exists(select 1 from private.coach_attendance_alerts where student_id=student) then raise exception 'FAIL undo leaves stale alert'; end if;
 -- Two most recent scheduled sessions remain a streak while today is pending.
 insert into public.attendance(student_id,created_at,source)
 select student,(d::timestamp+interval '12 hours') at time zone 'America/Lima','manual'
 from (select today-n as d from generate_series(1,10) n where extract(dow from today-n) in (1,3,5) order by d desc limit 2) days;
 result:=public.entrenador_historial_asistencia(t,student);
 if (result->>'streak')::integer<>2 then raise exception 'FAIL scheduled streak: %',result; end if;
 update public.students set horario=null where id=student;
 result:=public.entrenador_historial_asistencia(t,student);
 if result->>'streak' is not null then raise exception 'FAIL unknown schedule invented streak'; end if;
end;
$test$;
select 'PASS: auth, today-only writes, 15/16-day grace, idempotence, admin inbox/ack, undo cleanup, scheduled streak' as verification;
rollback;
