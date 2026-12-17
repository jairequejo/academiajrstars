-- ═══════════════════════════════════════════════════════════════════════════
-- PANEL ENTRENADORES v2:
--   1. verify_entrenador_access devuelve perfil operativo (id, nombre, apellidos, sede, horarios).
--   2. entrenador_lookup resuelve credenciales/UUID/DNI y devuelve datos + last_bio.
--   3. entrenador_asistencia_dia(p_token, p_fecha) devuelve roster y asistencia de un día (America/Lima) + coach.
--   4. entrenador_marcar_asistencia acepta p_fecha y p_source ('scanner'|'qr'|'nfc'|'manual').
--   5. entrenador_quitar_asistencia permite corregir una asistencia manual del día seleccionado.
--   6. entrenador_guardar_biometria valida rangos y acepta p_fecha.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

alter table public.biometria
  add column if not exists fecha text,
  add column if not exists tiempo_sprint numeric;

alter table public.attendance
  add column if not exists source text default 'scanner';

-- Eliminar sobrecargas previas para evitar ambigüedad PGRST203 en PostgREST.
drop function if exists public.entrenador_marcar_asistencia(text, uuid, uuid);
drop function if exists public.entrenador_marcar_asistencia(text, uuid, uuid, date, text);
drop function if exists public.entrenador_quitar_asistencia(text, uuid, date);
drop function if exists public.entrenador_guardar_biometria(text, uuid, numeric, numeric, numeric);
drop function if exists public.entrenador_guardar_biometria(text, uuid, numeric, numeric, numeric, text);
drop function if exists public.entrenador_asistencia_dia(text, date);

create or replace function public.verify_entrenador_access(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
  v_nombre text;
  v_apellidos text;
  v_sede text;
  v_horarios text;
  v_hash text;
begin
  if p_token is null or length(p_token) < 20 then
    return jsonb_build_object('valid', false);
  end if;

  v_hash := encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'::text), 'hex');

  select e.id::text, e.nombre, e.apellidos, e.sede, e.horarios
  into v_id, v_nombre, v_apellidos, v_sede, v_horarios
  from public.entrenadores e
  where e.is_active is true
    and e.token_hash = v_hash
  limit 1;

  if v_id is null then
    return jsonb_build_object('valid', false);
  end if;

  update public.entrenadores
  set last_used_at = now()
  where id::text = v_id;

  return jsonb_build_object(
    'valid', true,
    'id', v_id,
    'nombre', v_nombre,
    'apellidos', v_apellidos,
    'sede', v_sede,
    'horarios', v_horarios
  );
end;
$$;

create or replace function public.entrenador_lookup(p_token text, p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_entrenador text;
  v_code text := btrim(coalesce(p_code, ''));
  v_sid uuid;
  v_cid uuid;
  v_student jsonb;
begin
  v_entrenador := private.entrenador_id_from_token(p_token);
  if v_entrenador is null then
    raise exception 'Token de entrenador inválido' using errcode = '42501';
  end if;

  if length(v_code) = 0 then
    return jsonb_build_object('found', false);
  end if;

  select r.student_id, r.credential_id
  into v_sid, v_cid
  from private.resolve_credential(v_code) r
  limit 1;

  if v_sid is null then
    if v_code ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select s.id into v_sid
      from public.students s
      where s.id = v_code::uuid
      limit 1;
    else
      select s.id into v_sid
      from public.students s
      where s.is_active is true
        and (s.dni = v_code or upper(coalesce(s.codigo_legacy, '')) = upper(v_code))
      limit 1;
    end if;
  end if;

  if v_sid is null then
    return jsonb_build_object('found', false);
  end if;

  select jsonb_build_object(
    'id', s.id,
    'full_name', s.full_name,
    'valid_until', s.valid_until,
    'is_active', s.is_active,
    'sede', s.sede,
    'horario', s.horario,
    'turno', s.turno,
    'grupo', s.grupo,
    'last_bio', (
      select (to_jsonb(b) - 'id' - 'student_id')
      from public.biometria b
      where b.student_id = s.id
      order by b.created_at desc
      limit 1
    )
  )
  into v_student
  from public.students s
  where s.id = v_sid;

  return jsonb_build_object(
    'found', true,
    'student', v_student,
    'credential_id', v_cid
  );
end;
$$;

create or replace function public.entrenador_asistencia_dia(
  p_token text,
  p_fecha date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_entrenador text;
  v_fecha date := coalesce(p_fecha, (now() at time zone 'America/Lima')::date);
  v_day_start timestamptz := (v_fecha::timestamp at time zone 'America/Lima');
  v_day_end timestamptz := ((v_fecha + 1)::timestamp at time zone 'America/Lima');
  v_coach jsonb;
  v_students jsonb;
begin
  v_entrenador := private.entrenador_id_from_token(p_token);
  if v_entrenador is null then
    raise exception 'Token de entrenador inválido' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', e.id::text,
    'nombre', e.nombre,
    'apellidos', e.apellidos,
    'sede', e.sede,
    'horarios', e.horarios
  )
  into v_coach
  from public.entrenadores e
  where e.id::text = v_entrenador
  limit 1;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'full_name', s.full_name,
        'first_names', s.first_names,
        'last_names', s.last_names,
        'codigo_legacy', s.codigo_legacy,
        'dni', s.dni,
        'horario', s.horario,
        'turno', s.turno,
        'sede', s.sede,
        'grupo', s.grupo,
        'categoria', s.categoria,
        'valid_until', s.valid_until,
        'present', (a.created_at is not null),
        'time', a.created_at,
        'attendance_source', a.source,
        'last_bio', (
          select (to_jsonb(b) - 'id' - 'student_id')
          from public.biometria b
          where b.student_id = s.id
          order by b.created_at desc
          limit 1
        )
      ) order by s.full_name
    ),
    '[]'::jsonb
  )
  into v_students
  from public.students s
  left join lateral (
    select att.created_at, att.source
    from public.attendance att
    where att.student_id = s.id
      and att.created_at >= v_day_start
      and att.created_at < v_day_end
    order by att.created_at desc
    limit 1
  ) a on true
  where s.is_active is true;

  return jsonb_build_object(
    'fecha', v_fecha,
    'coach', coalesce(v_coach, '{}'::jsonb),
    'students', v_students
  );
end;
$$;

create or replace function public.entrenador_asistencia_hoy(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payload jsonb;
begin
  v_payload := public.entrenador_asistencia_dia(p_token, null);
  return coalesce(v_payload->'students', '[]'::jsonb);
end;
$$;

create or replace function public.entrenador_marcar_asistencia(
  p_token text,
  p_student_id uuid,
  p_credential_id uuid default null,
  p_fecha date default null,
  p_source text default 'scanner'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entrenador text;
  v_today date := (now() at time zone 'America/Lima')::date;
  v_fecha date := coalesce(p_fecha, v_today);
  v_day_start timestamptz := (v_fecha::timestamp at time zone 'America/Lima');
  v_day_end timestamptz := ((v_fecha + 1)::timestamp at time zone 'America/Lima');
  v_source text := lower(btrim(coalesce(p_source, 'scanner')));
  v_created_at timestamptz;
  v_exists boolean;
begin
  v_entrenador := private.entrenador_id_from_token(p_token);
  if v_entrenador is null then
    raise exception 'Token de entrenador inválido' using errcode = '42501';
  end if;

  if p_student_id is null then
    raise exception 'Alumno requerido' using errcode = '22023';
  end if;

  if v_source not in ('scanner', 'qr', 'nfc', 'manual') then
    v_source := 'scanner';
  end if;

  select exists (
    select 1
    from public.attendance a
    where a.student_id = p_student_id
      and a.created_at >= v_day_start
      and a.created_at < v_day_end
  ) into v_exists;

  if v_exists then
    return jsonb_build_object('status', 'duplicado', 'fecha', v_fecha);
  end if;

  v_created_at := case
    when v_fecha = v_today then now()
    else ((v_fecha::timestamp + interval '12 hours') at time zone 'America/Lima')
  end;

  insert into public.attendance (student_id, credential_id, created_at, source)
  values (p_student_id, p_credential_id, v_created_at, v_source);

  return jsonb_build_object(
    'status', 'ok',
    'fecha', v_fecha,
    'time', v_created_at,
    'source', v_source
  );
end;
$$;

create or replace function public.entrenador_quitar_asistencia(
  p_token text,
  p_student_id uuid,
  p_fecha date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entrenador text;
  v_fecha date := coalesce(p_fecha, (now() at time zone 'America/Lima')::date);
  v_day_start timestamptz := (v_fecha::timestamp at time zone 'America/Lima');
  v_day_end timestamptz := ((v_fecha + 1)::timestamp at time zone 'America/Lima');
  v_deleted integer := 0;
begin
  v_entrenador := private.entrenador_id_from_token(p_token);
  if v_entrenador is null then
    raise exception 'Token de entrenador inválido' using errcode = '42501';
  end if;

  if p_student_id is null then
    raise exception 'Alumno requerido' using errcode = '22023';
  end if;

  delete from public.attendance a
  where a.student_id = p_student_id
    and a.created_at >= v_day_start
    and a.created_at < v_day_end;

  get diagnostics v_deleted = row_count;

  return jsonb_build_object(
    'status', 'ok',
    'fecha', v_fecha,
    'deleted', v_deleted
  );
end;
$$;

create or replace function public.entrenador_guardar_biometria(
  p_token text,
  p_student_id uuid,
  p_talla numeric default null,
  p_peso numeric default null,
  p_sprint numeric default null,
  p_fecha text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entrenador text;
  v_now_lima timestamp := (now() at time zone 'America/Lima');
  v_months text[] := array['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  v_fecha text;
  v_row public.biometria;
begin
  v_entrenador := private.entrenador_id_from_token(p_token);
  if v_entrenador is null then
    raise exception 'Token de entrenador inválido' using errcode = '42501';
  end if;

  if p_student_id is null then
    raise exception 'Alumno requerido' using errcode = '22023';
  end if;

  if p_talla is null and p_peso is null and p_sprint is null then
    raise exception 'Ingresa al menos una medición' using errcode = '22023';
  end if;

  if p_talla is not null and (p_talla <= 0 or p_talla > 2.5) then
    raise exception 'La estatura debe estar entre 0.01 y 2.50 m' using errcode = '22023';
  end if;

  if p_peso is not null and (p_peso <= 0 or p_peso > 200) then
    raise exception 'El peso debe estar entre 0.1 y 200 kg' using errcode = '22023';
  end if;

  if p_sprint is not null and (p_sprint <= 0 or p_sprint > 60) then
    raise exception 'El sprint debe estar entre 0.01 y 60 seg' using errcode = '22023';
  end if;

  v_fecha := coalesce(
    nullif(btrim(coalesce(p_fecha, '')), ''),
    v_months[extract(month from v_now_lima)::int] || ' ' || extract(year from v_now_lima)::int::text
  );

  insert into public.biometria (student_id, fecha, talla, peso, tiempo_sprint)
  values (p_student_id, v_fecha, p_talla, p_peso, p_sprint)
  returning * into v_row;

  return jsonb_build_object(
    'status', 'ok',
    'record', (to_jsonb(v_row) - 'id' - 'student_id')
  );
end;
$$;

revoke all on function public.verify_entrenador_access(text) from public;
revoke all on function public.entrenador_lookup(text, text) from public;
revoke all on function public.entrenador_asistencia_dia(text, date) from public;
revoke all on function public.entrenador_asistencia_hoy(text) from public;
revoke all on function public.entrenador_marcar_asistencia(text, uuid, uuid, date, text) from public;
revoke all on function public.entrenador_quitar_asistencia(text, uuid, date) from public;
revoke all on function public.entrenador_guardar_biometria(text, uuid, numeric, numeric, numeric, text) from public;

grant execute on function public.verify_entrenador_access(text) to anon, authenticated;
grant execute on function public.entrenador_lookup(text, text) to anon, authenticated;
grant execute on function public.entrenador_asistencia_dia(text, date) to anon, authenticated;
grant execute on function public.entrenador_asistencia_hoy(text) to anon, authenticated;
grant execute on function public.entrenador_marcar_asistencia(text, uuid, uuid, date, text) to anon, authenticated;
grant execute on function public.entrenador_quitar_asistencia(text, uuid, date) to anon, authenticated;
grant execute on function public.entrenador_guardar_biometria(text, uuid, numeric, numeric, numeric, text) to anon, authenticated;

commit;
