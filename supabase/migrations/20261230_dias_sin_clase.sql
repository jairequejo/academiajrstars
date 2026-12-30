-- Días sin clases (feriado, lluvia…): no cuentan como falta ni cortan la racha.
-- Grupos y horarios que se crean desde el panel, con cualquier combinación de días.
-- Fecha en que cada alumno empieza a entrenar.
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

-- Días de un horario (0 = domingo): LMV, LXS, MJS o escritos con sus días, como «Lu-Vi».
create or replace function private.dias_de_horario(p_horario text)
returns integer[] language sql immutable set search_path = '' as $$
 select case upper(btrim(p_horario))
  when 'LMV' then array[1,3,5]
  when 'LXS' then array[1,3,6]
  when 'MJS' then array[2,4,6]
  else (select array_agg(d.n order by d.n)
   from unnest(string_to_array(upper(btrim(p_horario)), '-')) x(codigo)
   join (values ('DO',0),('LU',1),('MA',2),('MI',3),('JU',4),('VI',5),('SA',6)) d(codigo,n) on d.codigo=x.codigo)
 end;
$$;
revoke all on function private.dias_de_horario(text) from public,anon,authenticated;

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
 v_days := private.dias_de_horario(v_horario);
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

-- ── Fecha en que empieza a entrenar ──
alter table public.students add column if not exists fecha_inicio date;

-- ── Grupos: cualquier combinación de días y cualquier duración ──
do $$
declare v_nombre text;
begin
 for v_nombre in select conname from pg_constraint
  where conrelid='public.training_groups'::regclass and contype='c'
   and (pg_get_constraintdef(oid) like '%day_pattern%' or pg_get_constraintdef(oid) like '%starts_at%')
 loop
  execute format('alter table public.training_groups drop constraint %I', v_nombre);
 end loop;
end;
$$;
alter table public.training_groups
 add constraint training_groups_dias_check check (day_pattern in ('LXS','MJS','LMV')
  or day_pattern ~ '^(Lu|Ma|Mi|Ju|Vi|Sa|Do)(-(Lu|Ma|Mi|Ju|Vi|Sa|Do))*$'),
 add constraint training_groups_horas_check check (ends_at > starts_at);

-- Crea o edita un grupo. Si cambia, sus alumnos quedan con el horario nuevo en la misma operación.
create or replace function public.admin_guardar_grupo(p_grupo jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 v_id uuid := nullif(p_grupo->>'id','')::uuid;
 v_sede public.sedes%rowtype;
 v_antes public.training_groups%rowtype;
 v_grupo public.training_groups%rowtype;
 v_code text := upper(btrim(coalesce(p_grupo->>'code','')));
 v_dias text := btrim(coalesce(p_grupo->>'day_pattern',''));
 v_label text := btrim(coalesce(p_grupo->>'label',''));
 v_de time := (p_grupo->>'starts_at')::time;
 v_a time := (p_grupo->>'ends_at')::time;
 v_turno text;
 v_alumnos integer := 0;
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 select * into v_sede from public.sedes where nombre=p_grupo->>'sede' and is_active is true;
 if not found then raise exception 'Elige una sede activa.' using errcode='22023'; end if;
 if v_code='' or char_length(v_code)>6 then raise exception 'El nombre del grupo debe tener de 1 a 6 letras o números.' using errcode='22023'; end if;
 if private.dias_de_horario(v_dias) is null or v_label='' then raise exception 'Elige al menos un día.' using errcode='22023'; end if;
 if v_de is null or v_a is null or v_a<=v_de then raise exception 'Revisa la hora de inicio y de término.' using errcode='22023'; end if;
 v_turno := case when v_de < time '12:00' then 'mañana' else 'tarde' end;

 if v_id is null then
  insert into public.training_groups(sede_id,code,day_pattern,turno,starts_at,ends_at,label,saturday_note,is_active)
  values(v_sede.id,v_code,v_dias,v_turno,v_de,v_a,v_label,nullif(btrim(p_grupo->>'saturday_note'),''),true)
  returning * into v_grupo;
 else
  select * into v_antes from public.training_groups where id=v_id and sede_id=v_sede.id for update;
  if not found then raise exception 'Ese grupo ya no existe.' using errcode='22023'; end if;
  update public.training_groups set code=v_code,day_pattern=v_dias,turno=v_turno,starts_at=v_de,ends_at=v_a,
   label=v_label,saturday_note=nullif(btrim(p_grupo->>'saturday_note'),''),is_active=true
  where id=v_id returning * into v_grupo;
  update public.students set horario=v_dias,turno=v_turno,grupo=v_code,training_group_id=v_id
  where training_group_id=v_id
   or (training_group_id is null and sede=v_sede.nombre and grupo=v_antes.code and horario=v_antes.day_pattern);
  get diagnostics v_alumnos=row_count;
  update public.preinscripciones set horario=v_dias,turno=v_turno,grupo=v_code
  where training_group_id=v_id and status='pendiente';
 end if;
 return jsonb_build_object('grupo',to_jsonb(v_grupo),'alumnos',v_alumnos);
end;
$$;
revoke all on function public.admin_guardar_grupo(jsonb) from public,anon;
grant execute on function public.admin_guardar_grupo(jsonb) to authenticated;

-- Cerrar no borra: el grupo deja de ofrecerse y se puede volver a abrir con el mismo nombre.
create or replace function public.admin_cerrar_grupo(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 v_grupo public.training_groups%rowtype;
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 select * into v_grupo from public.training_groups where id=p_id for update;
 if not found then raise exception 'Ese grupo ya no existe.' using errcode='22023'; end if;
 if exists(select 1 from public.students s where s.is_active is true and (s.training_group_id=p_id
  or (s.training_group_id is null and s.grupo=v_grupo.code and s.horario=v_grupo.day_pattern
   and s.sede=(select nombre from public.sedes where id=v_grupo.sede_id)))) then
  raise exception 'Primero pasa a sus alumnos a otro grupo.' using errcode='22023';
 end if;
 update public.training_groups set is_active=false where id=p_id;
 return jsonb_build_object('ok',true);
end;
$$;
revoke all on function public.admin_cerrar_grupo(uuid) from public,anon;
grant execute on function public.admin_cerrar_grupo(uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
