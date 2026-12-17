-- Coach workflow: today-only writes, 15-day grace alerts, read-only history.
-- Custom coach tokens are verified by the existing private token verifier.
-- No changes to payments, memberships, or other attendance dates.
begin;
create table if not exists private.coach_attendance_alerts (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.students(id),
 attendance_id uuid not null references public.attendance(id) on delete cascade,
 coach_id text not null,
 attendance_date date not null,
 overdue_days integer not null check (overdue_days > 15),
 created_at timestamptz not null default now(),
 acknowledged_at timestamptz,
 unique(student_id, attendance_date)
);
alter table private.coach_attendance_alerts enable row level security;
revoke all on private.coach_attendance_alerts from public, anon, authenticated;
create index if not exists coach_attendance_alerts_pending_idx
 on private.coach_attendance_alerts(created_at desc) where acknowledged_at is null;

create or replace function public.entrenador_marcar_asistencia(
 p_token text, p_student_id uuid, p_credential_id uuid default null,
 p_fecha date default null, p_source text default 'scanner'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 v_coach text := private.entrenador_id_from_token(p_token);
 v_today date := (now() at time zone 'America/Lima')::date;
 v_fecha date := coalesce(p_fecha,v_today);
 v_start timestamptz := v_fecha::timestamp at time zone 'America/Lima';
 v_source text := lower(btrim(coalesce(p_source,'scanner')));
 v_student public.students%rowtype;
 v_att public.attendance%rowtype;
 v_duplicate boolean;
 v_notified boolean := false;
begin
 if v_coach is null then raise exception 'Token de entrenador inválido' using errcode='42501'; end if;
 if v_fecha <> v_today then raise exception 'Solo puedes modificar la asistencia de hoy.' using errcode='22023'; end if;
 select * into v_student from public.students where id=p_student_id and is_active is true;
 if not found then raise exception 'Alumno no disponible' using errcode='22023'; end if;
 if v_source not in ('scanner','qr','nfc','manual') then v_source := 'scanner'; end if;
 if p_credential_id is not null and not exists(select 1 from public.credentials where id=p_credential_id and student_id=p_student_id) then
  raise exception 'Credencial inválida' using errcode='22023';
 end if;
 -- Serialize mark / undo for this student-day, including retries on a slow network.
 perform pg_advisory_xact_lock(hashtextextended(p_student_id::text || v_fecha::text, 0));
 select * into v_att from public.attendance where student_id=p_student_id
  and created_at>=v_start and created_at<v_start+interval '1 day' order by created_at limit 1;
 v_duplicate := found;
 if not v_duplicate then
  insert into public.attendance(student_id,credential_id,created_at,source)
  values(p_student_id,p_credential_id,now(),v_source) returning * into v_att;
 end if;
 -- Manual override never blocks arrival. The alert commits in the same transaction.
 if v_source='manual' and v_student.valid_until is not null and v_today-v_student.valid_until>15 then
  insert into private.coach_attendance_alerts(student_id,attendance_id,coach_id,attendance_date,overdue_days)
  values(p_student_id,v_att.id,v_coach,v_today,v_today-v_student.valid_until)
  on conflict(student_id,attendance_date) do nothing;
  v_notified := true;
 end if;
 return jsonb_build_object('status',case when v_duplicate then 'duplicado' else 'ok' end,
  'fecha',v_today,'time',v_att.created_at,'source',v_source,'admin_notified',v_notified);
end;
$$;

create or replace function public.entrenador_quitar_asistencia(
 p_token text,p_student_id uuid,p_fecha date default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 v_coach text := private.entrenador_id_from_token(p_token);
 v_today date := (now() at time zone 'America/Lima')::date;
 v_start timestamptz := v_today::timestamp at time zone 'America/Lima';
 v_deleted integer;
begin
 if v_coach is null then raise exception 'Token de entrenador inválido' using errcode='42501'; end if;
 if coalesce(p_fecha,v_today)<>v_today then raise exception 'Solo puedes modificar la asistencia de hoy.' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_student_id::text || v_today::text,0));
 delete from public.attendance where student_id=p_student_id and created_at>=v_start and created_at<v_start+interval '1 day';
 get diagnostics v_deleted=row_count;
 return jsonb_build_object('status','ok','fecha',v_today,'deleted',v_deleted);
end;
$$;

create or replace function private.coach_attendance_history(p_student_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
 v_today date := (now() at time zone 'America/Lima')::date;
 v_horario text;
 v_first date;
 v_days integer[];
 v_sessions jsonb;
 v_streak integer := 0;
 v_session record;
 v_stop boolean := false;
begin
 select upper(btrim(horario)) into v_horario from public.students where id=p_student_id;
 v_days := case v_horario when 'LMV' then array[1,3,5] when 'LXS' then array[1,3,6] when 'MJS' then array[2,4,6] else null end;
 select min((created_at at time zone 'America/Lima')::date) into v_first from public.attendance
 where student_id=p_student_id and created_at<(v_today+1)::timestamp at time zone 'America/Lima';
 if v_first is null then return jsonb_build_object('streak',case when v_days is null then null else 0 end,'sessions','[]'::jsonb); end if;
 v_first := greatest(v_first,v_today-365);
 with recorded as (
  select distinct (created_at at time zone 'America/Lima')::date as d from public.attendance
  where student_id=p_student_id and created_at>=v_first::timestamp at time zone 'America/Lima'
   and created_at<(v_today+1)::timestamp at time zone 'America/Lima'
 ), dates as (
  select v_first+n as d from generate_series(0,v_today-v_first) n
  where extract(dow from v_first+n)::integer=any(v_days)
  union select d from recorded
 )
 select coalesce(jsonb_agg(jsonb_build_object('date',dates.d,'present',recorded.d is not null) order by dates.d desc),'[]'::jsonb)
 into v_sessions from dates left join recorded using(d);
 -- Missing today's arrival is pending, never a broken streak during the session.
 for v_session in select value from jsonb_array_elements(v_sessions) loop
  if (v_session.value->>'date')::date=v_today and not (v_session.value->>'present')::boolean then continue; end if;
  if not (v_session.value->>'present')::boolean then v_stop:=true; end if;
  if not v_stop then v_streak:=v_streak+1; end if;
 end loop;
 return jsonb_build_object('streak',case when v_days is null then null else v_streak end,
  'sessions',(select coalesce(jsonb_agg(value),'[]'::jsonb) from (select value from jsonb_array_elements(v_sessions) limit 12) recent));
end;
$$;
revoke all on function private.coach_attendance_history(uuid) from public,anon,authenticated;

create or replace function public.entrenador_historial_asistencia(p_token text,p_student_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
 if private.entrenador_id_from_token(p_token) is null then raise exception 'Token de entrenador inválido' using errcode='42501'; end if;
 if not exists(select 1 from public.students where id=p_student_id and is_active is true) then raise exception 'Alumno no disponible' using errcode='22023'; end if;
 return private.coach_attendance_history(p_student_id);
end;
$$;

create or replace function public.admin_alertas_asistencia()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) from (
  select a.id,a.student_id,s.full_name,s.sede,a.attendance_date,a.overdue_days,a.created_at
  from private.coach_attendance_alerts a join public.students s on s.id=a.student_id
  where a.acknowledged_at is null order by a.created_at desc limit 100
 ) a);
end;
$$;
create or replace function public.admin_revisar_alerta_asistencia(p_alert_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 update private.coach_attendance_alerts set acknowledged_at=now() where id=p_alert_id and acknowledged_at is null;
end;
$$;

revoke all on function public.entrenador_marcar_asistencia(text,uuid,uuid,date,text) from public;
revoke all on function public.entrenador_quitar_asistencia(text,uuid,date) from public;
revoke all on function public.entrenador_historial_asistencia(text,uuid) from public;
grant execute on function public.entrenador_marcar_asistencia(text,uuid,uuid,date,text) to anon,authenticated;
grant execute on function public.entrenador_quitar_asistencia(text,uuid,date) to anon,authenticated;
grant execute on function public.entrenador_historial_asistencia(text,uuid) to anon,authenticated;
revoke all on function public.admin_alertas_asistencia() from public,anon;
revoke all on function public.admin_revisar_alerta_asistencia(uuid) from public,anon;
grant execute on function public.admin_alertas_asistencia() to authenticated;
grant execute on function public.admin_revisar_alerta_asistencia(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
