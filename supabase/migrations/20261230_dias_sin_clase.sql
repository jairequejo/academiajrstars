-- Días sin clases (feriado, lluvia…): no cuentan como falta ni cortan la racha.
-- Ejecutar una vez en Supabase > SQL Editor. No modifica ni borra asistencias. Se puede repetir sin daño.
begin;

create table if not exists public.dias_sin_clase (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  sede text, -- vacío = todas las sedes; si no, el mismo nombre que students.sede
  motivo text not null default 'Feriado' check (char_length(motivo) between 1 and 60),
  created_at timestamptz not null default now()
);
create unique index if not exists dias_sin_clase_unico
  on public.dias_sin_clase (fecha, lower(coalesce(sede, '')));

alter table public.dias_sin_clase enable row level security;
revoke all on public.dias_sin_clase from public, anon, authenticated;

-- Solo el administrador registra o quita días.
grant select, insert, delete on public.dias_sin_clase to authenticated;
drop policy if exists dias_sin_clase_admin on public.dias_sin_clase;
create policy dias_sin_clase_admin on public.dias_sin_clase
  to authenticated using (private.is_admin()) with check (private.is_admin());

-- El portal de las familias solo lee qué día y en qué sede; no hay datos de alumnos aquí.
grant select (fecha, sede) on public.dias_sin_clase to anon;
drop policy if exists dias_sin_clase_portal on public.dias_sin_clase;
create policy dias_sin_clase_portal on public.dias_sin_clase
  for select to anon using (true);

-- Historial del entrenador: igual que antes, pero omite los días sin clases.
create or replace function private.coach_attendance_history(p_student_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
 v_today date := (now() at time zone 'America/Lima')::date;
 v_horario text;
 v_sede text;
 v_first date;
 v_days integer[];
 v_sessions jsonb;
 v_streak integer := 0;
 v_session record;
 v_stop boolean := false;
begin
 select upper(btrim(horario)),lower(btrim(sede)) into v_horario,v_sede from public.students where id=p_student_id;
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
   and not exists (select 1 from public.dias_sin_clase x
    where x.fecha=v_first+n and (x.sede is null or lower(btrim(x.sede))=v_sede))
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

commit;
notify pgrst, 'reload schema';
