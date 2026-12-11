-- Migración integral de mejoras administrativas y auditoría de seguridad/rendimiento (2026-12-10):
-- 0. Cierre P0 de tablas expuestas a anon / políticas qual=true (historial_notificaciones, deudas, transacciones, tenants).
-- 1. Tallas y lote proveedor en uniform_orders.
-- 2. Tabla student_debts con RLS estricto para admins.
-- 3. RPC admin_inscribir_alumno con pago parcial, valid_until preciso, deudas y uniforme 'ambos' + talla.
-- 4. Endurecimiento de funciones SECURITY DEFINER (fix 42P13 + search_path = ''), entrenadores y coach_payments.
-- 5. Fix zona horaria America/Lima en entrenador_asistencia_hoy y entrenador_marcar_asistencia.
-- 6. RPC atómica admin_ajustar_credito (FOR UPDATE) para recargas/canjes sin descuadre.
-- 7. Higiene de notas (observacion -> notes), credenciales QR faltantes e índices de rendimiento.
begin;

create extension if not exists pgcrypto with schema extensions;

-- ── 0. CIERRE P0: TABLAS EXPUESTAS A ANON / POLÍTICAS PERMISIVAS ─────────────
do $$
declare
  v_table text;
  v_tables text[] := array['historial_notificaciones', 'deudas', 'transacciones', 'tenants'];
  v_policy record;
begin
  foreach v_table in array v_tables loop
    if exists (
      select 1
      from information_schema.tables
      where table_schema = 'public'
        and table_name = v_table
    ) then
      execute format('alter table public.%I enable row level security', v_table);
      execute format('revoke all on table public.%I from public, anon', v_table);

      -- Eliminar TODAS las políticas permisivas previas (se combinan con OR en Postgres).
      for v_policy in
        select policyname
        from pg_policies
        where schemaname = 'public'
          and tablename = v_table
      loop
        execute format('drop policy if exists %I on public.%I', v_policy.policyname, v_table);
      end loop;

      if v_table = 'historial_notificaciones' then
        execute 'revoke delete on table public.historial_notificaciones from authenticated';
        execute 'grant select, insert, update on table public.historial_notificaciones to authenticated';
        execute 'create policy historial_notificaciones_admin_select on public.historial_notificaciones for select to authenticated using (private.is_admin())';
        execute 'create policy historial_notificaciones_admin_insert on public.historial_notificaciones for insert to authenticated with check (private.is_admin())';
        execute 'create policy historial_notificaciones_admin_update on public.historial_notificaciones for update to authenticated using (private.is_admin()) with check (private.is_admin())';
      else
        execute format('grant select, insert, update, delete on table public.%I to authenticated', v_table);
        execute format(
          'create policy %I on public.%I for all to authenticated using (private.is_admin()) with check (private.is_admin())',
          v_table || '_admin_all',
          v_table
        );
      end if;
    end if;
  end loop;
end;
$$;

-- ── 1. UNIFORMES: TALLA Y LOTE PROVEEDOR ──────────────────────────────────────
alter table public.uniform_orders
  add column if not exists size text,
  add column if not exists supplier_batch_at timestamptz;

comment on column public.uniform_orders.size is
  'Talla del uniforme (6, 8, 10, 12, 14, 16, S, M, L, XL).';
comment on column public.uniform_orders.supplier_batch_at is
  'Fecha y hora en que el pedido fue enviado al proveedor en lote.';

-- ── 2. DEUDAS Y SALDOS DE ALUMNOS ─────────────────────────────────────────────
create table if not exists public.student_debts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  concept text not null,
  source text not null default 'manual' check (source in ('inscripcion', 'uniforme', 'manual')),
  total_amount numeric(10, 2) not null check (total_amount >= 0),
  paid_amount numeric(10, 2) not null default 0 check (paid_amount >= 0),
  remaining_amount numeric(10, 2) generated always as (greatest(total_amount - paid_amount, 0)) stored,
  status text not null default 'pendiente' check (status in ('pendiente', 'parcial', 'pagado', 'anulado')),
  due_date date,
  notes text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  created_by uuid default auth.uid()
);

create index if not exists student_debts_student_status_idx
  on public.student_debts (student_id, status, created_at desc);

alter table public.student_debts enable row level security;

revoke all on table public.student_debts from public, anon;
grant select, insert, update, delete on table public.student_debts to authenticated;

drop policy if exists student_debts_admin_all on public.student_debts;
create policy student_debts_admin_all
  on public.student_debts
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

comment on table public.student_debts is
  'Saldos pendientes, pagos parciales y deudas manuales de alumnos.';

-- ── 3. INSCRIPCIÓN CON PAGO PARCIAL, TALLA Y MODELO AMBOS ─────────────────────
create or replace function public.admin_inscribir_alumno(
  p_student jsonb,
  p_payment jsonb,
  p_uniform jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_student public.students;
  v_group public.training_groups;
  v_plan public.enrollment_promotions;
  v_today date := (now() at time zone 'America/Lima')::date;
  v_start date;
  v_end date;
  v_student_valid_until date;
  v_mat numeric;
  v_training numeric;
  v_fee numeric;
  v_uniform numeric := 0;
  v_total_expected numeric := 0;
  v_paid_now numeric := 0;
  v_saldo numeric := 0;
  v_variant text;
  v_code text;
  v_name text;
  v_number smallint;
  v_uni_type text := coalesce(nullif(btrim(p_uniform->>'tipo'), ''), 'completo');
  v_uni_size text := nullif(btrim(p_uniform->>'talla'), '');
  v_uni_color text := coalesce(nullif(btrim(p_uniform->>'color'), ''), 'salmon_granate');
  v_uni_first numeric(10, 2);
  v_uni_second numeric(10, 2);
  v_plan_id text := nullif(p_student->>'promotion_id', '');
  v_snapshot jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  if nullif(btrim(p_student->>'full_name'), '') is null then
    raise exception 'Indica el nombre del alumno';
  end if;
  if nullif(p_student->>'sede', '') is not null
     and not exists (select 1 from public.sedes where nombre = p_student->>'sede' and is_active) then
    raise exception 'Selecciona Bosque o Yecilu';
  end if;
  if nullif(p_student->>'training_group_id', '') is not null then
    select g.* into strict v_group
    from public.training_groups g
    join public.sedes s on s.id = g.sede_id
    where g.id = (p_student->>'training_group_id')::uuid
      and g.is_active
      and s.is_active
      and s.nombre = p_student->>'sede';
  end if;

  v_fee := coalesce((p_student->>'tarifa_mensual')::numeric, 80);
  v_mat := coalesce((p_payment->>'matricula')::numeric, 40);
  v_training := coalesce((p_payment->>'training_amount')::numeric, 0);
  v_start := coalesce(nullif(p_payment->>'fecha_inicio', '')::date, v_today);
  v_end := (date_trunc('month', v_start) + interval '1 month - 1 day')::date;

  if v_fee < 0 or v_mat < 0 or v_training < 0 then
    raise exception 'Los importes no pueden ser negativos';
  end if;

  if v_plan_id is not null then
    select * into strict v_plan
    from public.enrollment_promotions
    where id = v_plan_id
      and is_active
      and v_today between available_from and available_until;

    if v_mat <> 0 or v_training <> v_plan.amount then
      raise exception 'La promoción incluye matrícula y debe cobrarse por su importe completo';
    end if;

    v_start := v_plan.training_from;
    v_end := v_plan.training_until;
    v_snapshot := to_jsonb(v_plan) || jsonb_build_object('purchased_at', now());
  end if;

  v_name := coalesce(nullif(btrim(p_uniform->>'nombre'), ''), split_part(p_student->>'full_name', ' ', 1));
  v_number := nullif(btrim(p_uniform->>'numero'), '')::smallint;

  if v_plan_id is not null and cardinality(v_plan.uniform_variants) > 0 then
    if v_number is null then
      raise exception 'Indica el dorsal para los uniformes incluidos';
    end if;
  elsif coalesce((p_uniform->>'quiere')::boolean, false) and v_plan_id is null then
    if v_uni_type in ('completo', 'polo', 'short') and v_number is null then
      raise exception 'Indica el número de dorsal del uniforme' using errcode = '22023';
    end if;
    v_uniform := coalesce((p_uniform->>'monto')::numeric, 0);
    if v_uniform < 0 then
      raise exception 'El precio del uniforme no puede ser negativo';
    end if;
  end if;

  v_total_expected := v_mat + v_training + v_uniform;
  v_paid_now := coalesce(nullif(btrim(p_payment->>'pagado_hoy'), '')::numeric, v_total_expected);
  if v_paid_now < 0 or v_paid_now > v_total_expected then
    raise exception 'El monto pagado hoy debe estar entre 0 y %', v_total_expected using errcode = '22023';
  end if;
  v_saldo := greatest(v_total_expected - v_paid_now, 0);

  -- Si quedó pendiente completo (S/ 0 pagado hoy teniendo saldo > 0), mantener valid_until vencido para que aparezca en Cobranzas.
  -- Si es becado total (total = 0 y saldo = 0) o abonó hoy (> 0), se habilita hasta v_end.
  v_student_valid_until := case
    when v_paid_now = 0 and v_saldo > 0
      then (date_trunc('month', v_start) - interval '1 day')::date
    else v_end
  end;

  insert into public.students (
    first_names, last_names, full_name, dni, fecha_nacimiento,
    parent_name, parent_phone, parent_phone_secondary, notes,
    sede, horario, turno, grupo, categoria,
    tarifa_mensual, enrollment_amount, valid_until, is_active,
    training_group_id, enrollment_plan
  )
  values (
    p_student->>'first_names',
    nullif(p_student->>'last_names', ''),
    p_student->>'full_name',
    nullif(p_student->>'dni', ''),
    nullif(p_student->>'fecha_nacimiento', '')::date,
    nullif(p_student->>'parent_name', ''),
    nullif(p_student->>'parent_phone', ''),
    nullif(p_student->>'parent_phone_secondary', ''),
    nullif(p_student->>'notes', ''),
    p_student->>'sede',
    coalesce(v_group.day_pattern, nullif(p_student->>'horario', ''), 'Por asignar'),
    coalesce(v_group.turno, p_student->>'turno'),
    coalesce(v_group.code, p_student->>'grupo'),
    p_student->>'categoria',
    v_fee,
    v_mat,
    v_student_valid_until,
    true,
    v_group.id,
    v_snapshot
  )
  returning * into v_student;

  v_code := 'STU-' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.credentials (student_id, code, is_active)
  values (v_student.id, v_code, true);

  if v_paid_now > 0 then
    insert into public.mensualidades (student_id, monto, metodo_pago, fecha_inicio, fecha_vencimiento)
    values (v_student.id, v_paid_now, p_payment->>'metodo', v_start, v_end);
  end if;

  if v_saldo > 0 then
    insert into public.student_debts (
      student_id, concept, source, total_amount, paid_amount, status, notes
    )
    values (
      v_student.id,
      'Saldo de inscripción / matrícula',
      'inscripcion',
      v_total_expected,
      v_paid_now,
      case when v_paid_now > 0 then 'parcial' else 'pendiente' end,
      nullif(btrim(p_payment->>'deuda_nota'), '')
    );
  end if;

  if v_plan_id is not null then
    foreach v_variant in array v_plan.uniform_variants loop
      insert into public.uniform_orders (
        student_id, dorsal_name, dorsal_number, uniform_type, color_variant, size,
        amount, is_paid, paid_at, status, notes
      )
      values (
        v_student.id, v_name, v_number, 'completo', v_variant, v_uni_size,
        0, (v_saldo = 0), case when v_saldo = 0 then now() else null end,
        'pendiente', 'Incluido en promoción: ' || v_plan.label
      );
    end loop;
  elsif coalesce((p_uniform->>'quiere')::boolean, false) then
    if v_uni_color = 'ambos' then
      v_uni_first := round(v_uniform / 2.0, 2);
      v_uni_second := v_uniform - v_uni_first;
      insert into public.uniform_orders (
        student_id, dorsal_name, dorsal_number, uniform_type, color_variant, size,
        amount, is_paid, status
      )
      values
        (
          v_student.id, v_name, v_number, v_uni_type,
          'salmon_granate', v_uni_size, v_uni_first, (v_saldo = 0 and v_uni_first > 0), 'pendiente'
        ),
        (
          v_student.id, v_name, v_number, v_uni_type,
          'rojo_azul', v_uni_size, v_uni_second, (v_saldo = 0 and v_uni_second > 0), 'pendiente'
        );
    else
      insert into public.uniform_orders (
        student_id, dorsal_name, dorsal_number, uniform_type, color_variant, size,
        amount, is_paid, status
      )
      values (
        v_student.id,
        v_name,
        v_number,
        v_uni_type,
        case when v_uni_color in ('salmon_granate', 'rojo_azul') then v_uni_color else 'salmon_granate' end,
        v_uni_size,
        v_uniform,
        (v_saldo = 0 and v_uniform > 0),
        'pendiente'
      );
    end if;
  end if;

  return jsonb_build_object(
    'student', to_jsonb(v_student),
    'code', v_code,
    'plan', v_snapshot,
    'fecha_inicio', v_start,
    'fecha_vencimiento', v_student_valid_until,
    'total_esperado', v_total_expected,
    'pagado_hoy', v_paid_now,
    'saldo_pendiente', v_saldo
  );
end;
$fn$;

revoke all on function public.admin_inscribir_alumno(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.admin_inscribir_alumno(jsonb, jsonb, jsonb) to authenticated;

-- ── 4. ENTRENADORES, NÓMINA Y ENDURECIMIENTO SECURITY DEFINER (FIX 42P13) ─────
alter table public.entrenadores
  add column if not exists apellidos text,
  add column if not exists telefono text,
  add column if not exists sede text,
  add column if not exists horarios text,
  add column if not exists pago_mensual numeric(10, 2),
  add column if not exists modalidad_pago text not null default 'mensual';

create table if not exists public.coach_payments (
  id uuid primary key default gen_random_uuid(),
  entrenador_id text not null,
  periodo_mes text not null,
  monto numeric(10, 2) not null check (monto > 0),
  metodo_pago text not null default 'Efectivo',
  concepto text not null default 'Pago mensual',
  notes text,
  paid_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create index if not exists coach_payments_entrenador_periodo_idx
  on public.coach_payments (entrenador_id, periodo_mes, paid_at desc);

alter table public.coach_payments enable row level security;

revoke all on table public.coach_payments from public, anon;
grant select, insert, update, delete on table public.coach_payments to authenticated;

drop policy if exists coach_payments_admin_all on public.coach_payments;
create policy coach_payments_admin_all
  on public.coach_payments
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- Eliminar sobrecargas/firmas previas para evitar error 42P13 (cannot change return type) o ambigüedad.
do $$
declare
  v_fn regprocedure;
begin
  for v_fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'admin_list_entrenadores',
        'admin_update_entrenador',
        'admin_create_entrenador',
        'admin_rotate_entrenador_access',
        'admin_set_entrenador_active',
        'verify_entrenador_access',
        'admin_register_coach_payment',
        'admin_list_coach_payments',
        'admin_ajustar_credito'
      )
  loop
    execute format('drop function %s', v_fn);
  end loop;
end;
$$;

create function public.verify_entrenador_access(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
  v_nombre text;
begin
  if p_token is null or length(p_token) < 20 then
    return jsonb_build_object('valid', false);
  end if;

  select e.id::text, e.nombre
  into v_id, v_nombre
  from public.entrenadores e
  where e.is_active is true
    and e.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
  limit 1;

  if v_id is null then
    return jsonb_build_object('valid', false);
  end if;

  update public.entrenadores
  set last_used_at = now()
  where id::text = v_id;

  return jsonb_build_object('valid', true, 'nombre', v_nombre);
end;
$$;

create function public.admin_create_entrenador(p_nombre text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
  v_id text;
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then
    raise exception 'Nombre inválido' using errcode = '22023';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.entrenadores (nombre, token, token_hash, is_active)
  values (
    trim(p_nombre),
    null,
    encode(extensions.digest(v_token, 'sha256'), 'hex'),
    true
  )
  returning id::text into v_id;

  return jsonb_build_object('id', v_id, 'token', v_token);
end;
$$;

create function public.admin_rotate_entrenador_access(p_entrenador_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  update public.entrenadores
  set token = null,
      token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'),
      is_active = true
  where id::text = p_entrenador_id;

  if not found then
    raise exception 'Entrenador no encontrado' using errcode = 'P0002';
  end if;
  return jsonb_build_object('token', v_token);
end;
$$;

create function public.admin_set_entrenador_active(
  p_entrenador_id text,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  update public.entrenadores
  set is_active = p_is_active
  where id::text = p_entrenador_id;

  if not found then
    raise exception 'Entrenador no encontrado' using errcode = 'P0002';
  end if;
end;
$$;

create function public.admin_list_entrenadores()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_periodo text := to_char(now() at time zone 'America/Lima', 'YYYY-MM');
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(item order by item->>'nombre'), '[]'::jsonb)
  into v_result
  from (
    select jsonb_build_object(
      'id', e.id,
      'nombre', e.nombre,
      'apellidos', e.apellidos,
      'telefono', e.telefono,
      'sede', e.sede,
      'horarios', e.horarios,
      'pago_mensual', e.pago_mensual,
      'modalidad_pago', e.modalidad_pago,
      'is_active', e.is_active,
      'created_at', e.created_at,
      'last_used_at', e.last_used_at,
      'pagado_mes_actual', coalesce((
        select sum(cp.monto)
        from public.coach_payments cp
        where cp.entrenador_id = e.id::text
          and cp.periodo_mes = v_periodo
      ), 0),
      'ultimo_pago_at', (
        select max(cp.paid_at)
        from public.coach_payments cp
        where cp.entrenador_id = e.id::text
      )
    ) as item
    from public.entrenadores e
  ) rows;

  return v_result;
end;
$$;

create function public.admin_update_entrenador(
  p_entrenador_id text,
  p_nombre text,
  p_apellidos text default null,
  p_telefono text default null,
  p_pago_mensual numeric default null,
  p_sede text default null,
  p_horarios text default null,
  p_modalidad_pago text default 'mensual'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then
    raise exception 'Nombre inválido' using errcode = '22023';
  end if;

  update public.entrenadores
  set nombre = trim(p_nombre),
      apellidos = nullif(trim(coalesce(p_apellidos, '')), ''),
      telefono = nullif(trim(coalesce(p_telefono, '')), ''),
      pago_mensual = case when p_pago_mensual is not null and p_pago_mensual >= 0 then p_pago_mensual else null end,
      sede = nullif(trim(coalesce(p_sede, '')), ''),
      horarios = nullif(trim(coalesce(p_horarios, '')), ''),
      modalidad_pago = coalesce(nullif(trim(coalesce(p_modalidad_pago, '')), ''), 'mensual')
  where id::text = p_entrenador_id;

  if not found then
    raise exception 'Entrenador no encontrado' using errcode = 'P0002';
  end if;
end;
$$;

create function public.admin_register_coach_payment(
  p_entrenador_id text,
  p_monto numeric,
  p_metodo text default 'Efectivo',
  p_concepto text default 'Pago mensual',
  p_periodo_mes text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_periodo text;
  v_payment public.coach_payments;
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_monto is null or p_monto <= 0 then
    raise exception 'El monto debe ser mayor a 0' using errcode = '22023';
  end if;
  if not exists (select 1 from public.entrenadores e where e.id::text = p_entrenador_id) then
    raise exception 'Entrenador no encontrado' using errcode = 'P0002';
  end if;

  v_periodo := coalesce(
    nullif(trim(coalesce(p_periodo_mes, '')), ''),
    to_char(now() at time zone 'America/Lima', 'YYYY-MM')
  );

  insert into public.coach_payments (
    entrenador_id, periodo_mes, monto, metodo_pago, concepto, notes
  )
  values (
    p_entrenador_id,
    v_periodo,
    round(p_monto, 2),
    coalesce(nullif(trim(coalesce(p_metodo, '')), ''), 'Efectivo'),
    coalesce(nullif(trim(coalesce(p_concepto, '')), ''), 'Pago mensual'),
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning * into v_payment;

  return to_jsonb(v_payment);
end;
$$;

create function public.admin_list_coach_payments(
  p_entrenador_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_target text := nullif(trim(coalesce(p_entrenador_id, '')), '');
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(cp) order by cp.paid_at desc), '[]'::jsonb)
  into v_result
  from (
    select *
    from public.coach_payments
    where v_target is null or entrenador_id = v_target
    order by paid_at desc
    limit 100
  ) cp;

  return v_result;
end;
$$;

-- ── 5. FIX ZONA HORARIA PERÚ (AMERICA/LIMA) EN ASISTENCIAS ───────────────────
create or replace function public.entrenador_asistencia_hoy(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_entrenador text;
  v_day_start timestamptz := (date_trunc('day', now() at time zone 'America/Lima') at time zone 'America/Lima');
  v_result jsonb;
begin
  v_entrenador := private.entrenador_id_from_token(p_token);
  if v_entrenador is null then
    raise exception 'Token de entrenador inválido' using errcode = '42501';
  end if;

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
        'sede', s.sede,
        'grupo', s.grupo,
        'valid_until', s.valid_until,
        'present', (a.created_at is not null),
        'time', a.created_at
      ) order by s.full_name
    ),
    '[]'::jsonb
  )
  into v_result
  from public.students s
  left join lateral (
    select att.created_at
    from public.attendance att
    where att.student_id = s.id
      and att.created_at >= v_day_start
    order by att.created_at desc
    limit 1
  ) a on true
  where s.is_active is true;

  return v_result;
end;
$$;

create or replace function public.entrenador_marcar_asistencia(
  p_token text,
  p_student_id uuid,
  p_credential_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entrenador text;
  v_day_start timestamptz := (date_trunc('day', now() at time zone 'America/Lima') at time zone 'America/Lima');
  v_exists boolean;
begin
  v_entrenador := private.entrenador_id_from_token(p_token);
  if v_entrenador is null then
    raise exception 'Token de entrenador inválido' using errcode = '42501';
  end if;

  if p_student_id is null then
    raise exception 'Alumno requerido' using errcode = '22023';
  end if;

  select exists (
    select 1
    from public.attendance a
    where a.student_id = p_student_id
      and a.created_at >= v_day_start
  ) into v_exists;

  if v_exists then
    return jsonb_build_object('status', 'duplicado');
  end if;

  insert into public.attendance (student_id, credential_id, created_at, source)
  values (p_student_id, p_credential_id, now(), 'scanner');

  return jsonb_build_object('status', 'ok');
end;
$$;

-- ── 6. RPC ATÓMICA PARA CRÉDITOS DE BATIDOS (EVITA DESCUADRE) ────────────────
create function public.admin_ajustar_credito(
  p_student_id uuid,
  p_delta integer,
  p_movement_type text default 'ajuste',
  p_concept text default 'Movimiento en caja'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actual integer;
  v_nuevo integer;
  v_name text;
  v_type text := lower(trim(coalesce(p_movement_type, 'ajuste')));
  v_concept text := coalesce(nullif(trim(coalesce(p_concept, '')), ''), 'Movimiento en caja');
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_student_id is null or p_delta is null or p_delta = 0 then
    raise exception 'Cantidad de créditos inválida' using errcode = '22023';
  end if;
  if v_type not in ('recarga', 'canje', 'ajuste') then
    raise exception 'Tipo de movimiento inválido' using errcode = '22023';
  end if;

  select coalesce(s.batido_credits, 0), s.full_name
  into v_actual, v_name
  from public.students s
  where s.id = p_student_id
  for update;

  if not found then
    raise exception 'Alumno no encontrado' using errcode = 'P0002';
  end if;

  v_nuevo := v_actual + p_delta;
  if v_nuevo < 0 then
    raise exception 'Saldo insuficiente (% créditos disponibles)', v_actual using errcode = '22023';
  end if;

  update public.students
  set batido_credits = v_nuevo
  where id = p_student_id;

  insert into public.credit_movements (student_id, delta, movement_type, concept, balance_after)
  values (p_student_id, p_delta, v_type, v_concept, v_nuevo);

  return jsonb_build_object(
    'student_id', p_student_id,
    'full_name', v_name,
    'previous_balance', v_actual,
    'delta', p_delta,
    'balance', v_nuevo
  );
end;
$$;

-- Fijar search_path en admin_fotos_alumnos si existe
do $$
begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'admin_fotos_alumnos'
  ) then
    execute 'alter function public.admin_fotos_alumnos() set search_path = ''''';
  end if;
end;
$$;

-- Permisos estrictos sobre todas las funciones actualizadas
revoke all on function public.verify_entrenador_access(text) from public;
revoke all on function public.admin_create_entrenador(text) from public, anon;
revoke all on function public.admin_rotate_entrenador_access(text) from public, anon;
revoke all on function public.admin_set_entrenador_active(text, boolean) from public, anon;
revoke all on function public.admin_list_entrenadores() from public, anon;
revoke all on function public.admin_update_entrenador(text, text, text, text, numeric, text, text, text) from public, anon;
revoke all on function public.admin_register_coach_payment(text, numeric, text, text, text, text) from public, anon;
revoke all on function public.admin_list_coach_payments(text) from public, anon;
revoke all on function public.admin_ajustar_credito(uuid, integer, text, text) from public, anon;

grant execute on function public.verify_entrenador_access(text) to anon, authenticated;
grant execute on function public.admin_create_entrenador(text) to authenticated;
grant execute on function public.admin_rotate_entrenador_access(text) to authenticated;
grant execute on function public.admin_set_entrenador_active(text, boolean) to authenticated;
grant execute on function public.admin_list_entrenadores() to authenticated;
grant execute on function public.admin_update_entrenador(text, text, text, text, numeric, text, text, text) to authenticated;
grant execute on function public.admin_register_coach_payment(text, numeric, text, text, text, text) to authenticated;
grant execute on function public.admin_list_coach_payments(text) to authenticated;
grant execute on function public.admin_ajustar_credito(uuid, integer, text, text) to authenticated;

-- ── 7. HIGIENE DE DATOS, CREDENCIALES QR E ÍNDICES DE RENDIMIENTO ─────────────
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'students'
      and column_name = 'observacion'
  ) then
    execute $sql$
      update public.students
      set notes = nullif(btrim(observacion), '')
      where nullif(btrim(notes), '') is null
        and nullif(btrim(observacion), '') is not null
    $sql$;
  end if;
end;
$$;

-- Generar credencial activa para alumnos activos sin credencial vigente
insert into public.credentials (student_id, code, is_active)
select s.id, 'STU-' || encode(extensions.gen_random_bytes(24), 'hex'), true
from public.students s
where s.is_active is true
  and not exists (
    select 1
    from public.credentials c
    where c.student_id = s.id
      and c.is_active is true
  );

-- Índices para consultas críticas de Dashboard, Cobranzas, Scanner y Portal
create index if not exists students_active_valid_until_idx
  on public.students (is_active, valid_until);

create index if not exists credentials_student_active_idx
  on public.credentials (student_id)
  where is_active is true;

create index if not exists attendance_student_created_idx
  on public.attendance (student_id, created_at desc);

create index if not exists attendance_created_desc_idx
  on public.attendance (created_at desc);

create index if not exists mensualidades_student_created_idx
  on public.mensualidades (student_id, created_at desc);

create index if not exists mensualidades_created_desc_idx
  on public.mensualidades (created_at desc);

create index if not exists biometria_student_created_idx
  on public.biometria (student_id, created_at desc);

commit;
