-- Migración completa de mejoras administrativas:
-- 1. Tallas y lote proveedor en uniform_orders.
-- 2. Tabla student_debts con RLS estricto para admins.
-- 3. RPC admin_inscribir_alumno con pago parcial, deudas y uniforme 'ambos' + talla.
-- 4. Campos completos de entrenadores + tabla coach_payments y RPCs de nómina.
begin;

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
  v_uni_size text := nullif(btrim(p_uniform->>'talla'), '');
  v_uni_color text := coalesce(nullif(btrim(p_uniform->>'color'), ''), 'salmon_granate');
  v_uni_half numeric(10, 2);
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
  v_number := nullif(p_uniform->>'numero', '')::smallint;

  if v_plan_id is not null and cardinality(v_plan.uniform_variants) > 0 then
    if v_number is null then
      raise exception 'Indica el dorsal para los uniformes incluidos';
    end if;
  elsif coalesce((p_uniform->>'quiere')::boolean, false) and v_plan_id is null then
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
    v_end,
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
        0, true, now(), 'pendiente', 'Incluido en promoción: ' || v_plan.label
      );
    end loop;
  elsif coalesce((p_uniform->>'quiere')::boolean, false) then
    if v_uni_color = 'ambos' then
      v_uni_half := round(v_uniform / 2.0, 2);
      insert into public.uniform_orders (
        student_id, dorsal_name, dorsal_number, uniform_type, color_variant, size,
        amount, is_paid, status
      )
      values
        (
          v_student.id, v_name, v_number, coalesce(p_uniform->>'tipo', 'completo'),
          'salmon_granate', v_uni_size, v_uni_half, (v_saldo = 0 and v_uniform > 0), 'pendiente'
        ),
        (
          v_student.id, v_name, v_number, coalesce(p_uniform->>'tipo', 'completo'),
          'rojo_azul', v_uni_size, v_uni_half, (v_saldo = 0 and v_uniform > 0), 'pendiente'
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
        coalesce(p_uniform->>'tipo', 'completo'),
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
    'fecha_vencimiento', v_end,
    'total_esperado', v_total_expected,
    'pagado_hoy', v_paid_now,
    'saldo_pendiente', v_saldo
  );
end;
$fn$;

revoke all on function public.admin_inscribir_alumno(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.admin_inscribir_alumno(jsonb, jsonb, jsonb) to authenticated;

-- ── 4. ENTRENADORES Y NÓMINA (COACH PAYMENTS) ─────────────────────────────────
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

create or replace function public.admin_list_entrenadores()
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

-- Eliminar posibles firmas anteriores para evitar ambigüedad al llamar con 6 u 8 parámetros.
do $$
declare
  v_fn regprocedure;
begin
  for v_fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'admin_update_entrenador'
  loop
    execute format('drop function %s', v_fn);
  end loop;
end;
$$;

create or replace function public.admin_update_entrenador(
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

create or replace function public.admin_register_coach_payment(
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

create or replace function public.admin_list_coach_payments(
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

revoke all on function public.admin_list_entrenadores() from public, anon;
revoke all on function public.admin_update_entrenador(text, text, text, text, numeric, text, text, text) from public, anon;
revoke all on function public.admin_register_coach_payment(text, numeric, text, text, text, text) from public, anon;
revoke all on function public.admin_list_coach_payments(text) from public, anon;

grant execute on function public.admin_list_entrenadores() to authenticated;
grant execute on function public.admin_update_entrenador(text, text, text, text, numeric, text, text, text) to authenticated;
grant execute on function public.admin_register_coach_payment(text, numeric, text, text, text, text) to authenticated;
grant execute on function public.admin_list_coach_payments(text) to authenticated;

commit;
