-- Pre-inscripción pública para padres (con foto de DNI en esquema privado y autoborrado al resolver).
begin;

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;

-- ── 1. TABLA DE SOLICITUDES DE PRE-INSCRIPCIÓN ───────────────────────────────
create table if not exists public.preinscripciones (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  status text not null default 'pendiente' check (status in ('pendiente', 'aprobada', 'rechazada')),
  first_names text not null,
  last_names text,
  full_name text not null,
  dni text,
  fecha_nacimiento date,
  categoria text,
  parent_name text not null,
  parent_phone text not null,
  parent_phone_secondary text,
  notes text,
  sede text,
  horario text,
  turno text,
  grupo text,
  training_group_id uuid references public.training_groups(id) on delete set null,
  promotion_id text,
  uniform_wants boolean not null default false,
  uniform_type text default 'completo',
  uniform_color text default 'salmon_granate',
  uniform_size text,
  uniform_dorsal_name text,
  uniform_dorsal_number smallint check (uniform_dorsal_number is null or uniform_dorsal_number between 0 and 99),
  has_dni_photo boolean not null default false,
  has_payment_voucher boolean not null default false,
  consent_at timestamptz not null,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  review_notes text,
  approved_student_id uuid references public.students(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists preinscripciones_status_created_idx
  on public.preinscripciones (status, created_at desc);

create index if not exists preinscripciones_dni_idx
  on public.preinscripciones (dni)
  where dni is not null;

alter table public.preinscripciones enable row level security;

revoke all on table public.preinscripciones from public, anon;
grant select, insert, update, delete on table public.preinscripciones to authenticated;

drop policy if exists preinscripciones_admin_all on public.preinscripciones;
create policy preinscripciones_admin_all
  on public.preinscripciones
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

comment on table public.preinscripciones is
  'Solicitudes enviadas por padres antes de su verificación y matrícula oficial.';

-- ── 2. ADJUNTOS PRIVADOS (FOTO DNI + COMPROBANTE OPCIONAL CON TTL) ───────────
create table if not exists private.preinscripcion_media (
  preinscripcion_id uuid primary key references public.preinscripciones(id) on delete cascade,
  dni_image_data text check (
    dni_image_data is null or (
      dni_image_data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'
      and length(dni_image_data) <= 350000
    )
  ),
  voucher_image_data text check (
    voucher_image_data is null or (
      voucher_image_data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'
      and length(voucher_image_data) <= 350000
    )
  ),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 days')
);

alter table private.preinscripcion_media enable row level security;
revoke all on table private.preinscripcion_media from public, anon, authenticated;

-- ── 3. CATÁLOGO PÚBLICO ESTRECHO (SIN EXPONER TABLAS DIRECTAS A ANON) ─────────
create or replace function public.public_catalogo_inscripcion()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Lima')::date;
  v_sedes jsonb;
  v_groups jsonb;
  v_promotions jsonb;
begin
  select coalesce(
    jsonb_agg(
      jsonb_build_object('nombre', s.nombre, 'alias', s.alias)
      order by s.nombre
    ),
    '[]'::jsonb
  )
  into v_sedes
  from public.sedes s
  where s.is_active is true;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', g.id,
        'sede_nombre', s.nombre,
        'sede_alias', s.alias,
        'code', g.code,
        'day_pattern', g.day_pattern,
        'turno', g.turno,
        'starts_at', g.starts_at,
        'ends_at', g.ends_at,
        'label', g.label,
        'saturday_note', g.saturday_note
      )
      order by s.nombre, g.starts_at
    ),
    '[]'::jsonb
  )
  into v_groups
  from public.training_groups g
  join public.sedes s on s.id = g.sede_id
  where g.is_active is true
    and s.is_active is true;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'label', p.label,
        'amount', p.amount,
        'available_from', p.available_from,
        'available_until', p.available_until,
        'training_from', p.training_from,
        'training_until', p.training_until,
        'uniform_variants', p.uniform_variants,
        'includes_enrollment', p.includes_enrollment
      )
      order by p.amount
    ),
    '[]'::jsonb
  )
  into v_promotions
  from public.enrollment_promotions p
  where p.is_active is true
    and v_today between p.available_from and p.available_until;

  return jsonb_build_object(
    'sedes', v_sedes,
    'groups', v_groups,
    'promotions', v_promotions
  );
end;
$$;

-- ── 4. RECEPCIÓN SEGURA DE PRE-INSCRIPCIÓN PÚBLICA ───────────────────────────
create or replace function public.enviar_preinscripcion(
  p_data jsonb,
  p_dni_foto text,
  p_voucher_foto text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_first text := nullif(btrim(coalesce(p_data->>'first_names', '')), '');
  v_last text := nullif(btrim(coalesce(p_data->>'last_names', '')), '');
  v_full text;
  v_dni text := nullif(regexp_replace(coalesce(p_data->>'dni', ''), '\D', '', 'g'), '');
  v_birth date := nullif(btrim(coalesce(p_data->>'fecha_nacimiento', '')), '')::date;
  v_cat text := nullif(btrim(coalesce(p_data->>'categoria', '')), '');
  v_parent text := nullif(btrim(coalesce(p_data->>'parent_name', '')), '');
  v_phone text := nullif(btrim(coalesce(p_data->>'parent_phone', '')), '');
  v_phone_digits text;
  v_phone_alt text := nullif(btrim(coalesce(p_data->>'parent_phone_secondary', '')), '');
  v_notes text := nullif(left(btrim(coalesce(p_data->>'notes', '')), 400), '');
  v_sede text := nullif(btrim(coalesce(p_data->>'sede', '')), '');
  v_group_id_raw text := nullif(btrim(coalesce(p_data->>'training_group_id', '')), '');
  v_group_id uuid;
  v_group_day_pattern text;
  v_group_turno text;
  v_group_code text;
  v_group_sede text;
  v_horario text := nullif(btrim(coalesce(p_data->>'horario', '')), '');
  v_turno text := nullif(btrim(coalesce(p_data->>'turno', '')), '');
  v_grupo text := nullif(btrim(coalesce(p_data->>'grupo', '')), '');
  v_promo text := nullif(btrim(coalesce(p_data->>'promotion_id', '')), '');
  v_uni_wants boolean := coalesce((p_data->>'uniform_wants')::boolean, false);
  v_uni_type text := coalesce(nullif(btrim(coalesce(p_data->>'uniform_type', '')), ''), 'completo');
  v_uni_color text := coalesce(nullif(btrim(coalesce(p_data->>'uniform_color', '')), ''), 'salmon_granate');
  v_uni_size text := nullif(upper(btrim(coalesce(p_data->>'uniform_size', ''))), '');
  v_uni_dorsal_name text := nullif(upper(left(btrim(coalesce(p_data->>'uniform_dorsal_name', '')), 30)), '');
  v_uni_dorsal_num smallint := nullif(btrim(coalesce(p_data->>'uniform_dorsal_number', '')), '')::smallint;
  v_consent boolean := coalesce((p_data->>'consent')::boolean, false);
  v_dni_img text := nullif(btrim(coalesce(p_dni_foto, '')), '');
  v_voucher_img text := nullif(btrim(coalesce(p_voucher_foto, '')), '');
  v_code text;
  v_id uuid;
begin
  if not v_consent then
    raise exception 'Debes aceptar el consentimiento del apoderado antes de enviar.' using errcode = '22023';
  end if;
  if v_first is null then
    raise exception 'Indica los nombres del jugador.' using errcode = '22023';
  end if;
  if v_parent is null then
    raise exception 'Indica el nombre del padre o apoderado.' using errcode = '22023';
  end if;
  v_phone_digits := regexp_replace(coalesce(v_phone, ''), '\D', '', 'g');
  if length(v_phone_digits) < 9 then
    raise exception 'Ingresa un número de WhatsApp válido (9 dígitos).' using errcode = '22023';
  end if;
  if v_dni is not null and length(v_dni) <> 8 then
    raise exception 'El DNI del jugador debe tener 8 dígitos.' using errcode = '22023';
  end if;

  if v_dni_img is null or v_dni_img !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' then
    raise exception 'Adjunta la foto del DNI del jugador en formato JPEG.' using errcode = '22023';
  end if;
  if length(v_dni_img) > 350000 then
    raise exception 'La foto del DNI es demasiado pesada. Intenta con una captura más liviana.' using errcode = '22023';
  end if;
  if v_voucher_img is not null then
    if v_voucher_img !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' or length(v_voucher_img) > 350000 then
      raise exception 'El comprobante de pago debe ser una imagen válida y liviana.' using errcode = '22023';
    end if;
  end if;

  if v_uni_type not in ('completo', 'polo', 'short', 'medias') then
    v_uni_type := 'completo';
  end if;
  if v_uni_color not in ('salmon_granate', 'rojo_azul', 'ambos') then
    v_uni_color := 'salmon_granate';
  end if;

  -- Purgar adjuntos expirados (> 15 días sin revisión).
  delete from private.preinscripcion_media where expires_at < now();

  -- Freno anti-duplicado de 3 minutos.
  if exists (
    select 1
    from public.preinscripciones p
    where p.status = 'pendiente'
      and p.created_at >= now() - interval '3 minutes'
      and (
        regexp_replace(p.parent_phone, '\D', '', 'g') = v_phone_digits
        or (v_dni is not null and p.dni = v_dni)
      )
  ) then
    raise exception 'Ya recibimos tu solicitud hace un momento. Nuestro equipo la revisará en breve.' using errcode = '23505';
  end if;

  if v_group_id_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select g.id, g.day_pattern, g.turno, g.code, s.nombre
    into v_group_id, v_group_day_pattern, v_group_turno, v_group_code, v_group_sede
    from public.training_groups g
    join public.sedes s on s.id = g.sede_id
    where g.id = v_group_id_raw::uuid
      and g.is_active is true
      and s.is_active is true;
    if found then
      v_sede := coalesce(v_sede, v_group_sede);
      v_horario := coalesce(v_group_day_pattern, v_horario);
      v_turno := coalesce(v_group_turno, v_turno);
      v_grupo := coalesce(v_group_code, v_grupo);
    end if;
  end if;

  if v_cat is null and v_birth is not null then
    v_cat := extract(year from v_birth)::int::text;
  end if;

  v_full := concat_ws(' ', v_first, v_last);
  v_code := 'PRE-' || upper(substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 6));

  insert into public.preinscripciones (
    codigo, status, first_names, last_names, full_name, dni, fecha_nacimiento, categoria,
    parent_name, parent_phone, parent_phone_secondary, notes,
    sede, horario, turno, grupo, training_group_id, promotion_id,
    uniform_wants, uniform_type, uniform_color, uniform_size, uniform_dorsal_name, uniform_dorsal_number,
    has_dni_photo, has_payment_voucher, consent_at
  )
  values (
    v_code, 'pendiente', v_first, v_last, v_full, v_dni, v_birth, v_cat,
    v_parent, v_phone, v_phone_alt, v_notes,
    v_sede, v_horario, v_turno, v_grupo, v_group_id, v_promo,
    v_uni_wants, v_uni_type, v_uni_color, v_uni_size, v_uni_dorsal_name, v_uni_dorsal_num,
    true, (v_voucher_img is not null), now()
  )
  returning id into v_id;

  insert into private.preinscripcion_media (preinscripcion_id, dni_image_data, voucher_image_data)
  values (v_id, v_dni_img, v_voucher_img);

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'codigo', v_code,
    'full_name', v_full
  );
end;
$$;

-- ── 5. GESTIÓN ADMIN (LISTADO, VISTA DE DNI Y RESOLUCIÓN CON AUTOBORRADO) ─────
create or replace function public.admin_listar_preinscripciones(p_status text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_filter text := nullif(btrim(coalesce(p_status, '')), '');
  v_items jsonb;
  v_counts jsonb;
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  -- Limpiar adjuntos vencidos y actualizar banderas si caducaron.
  delete from private.preinscripcion_media where expires_at < now();
  update public.preinscripciones p
  set has_dni_photo = false,
      has_payment_voucher = false
  where (p.has_dni_photo or p.has_payment_voucher)
    and not exists (select 1 from private.preinscripcion_media m where m.preinscripcion_id = p.id);

  select jsonb_build_object(
    'pendiente', count(*) filter (where status = 'pendiente'),
    'aprobada', count(*) filter (where status = 'aprobada'),
    'rechazada', count(*) filter (where status = 'rechazada')
  )
  into v_counts
  from public.preinscripciones;

  select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at desc), '[]'::jsonb)
  into v_items
  from public.preinscripciones p
  where v_filter is null or p.status = v_filter;

  return jsonb_build_object(
    'items', v_items,
    'counts', v_counts
  );
end;
$$;

create or replace function public.admin_ver_preinscripcion_media(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_media private.preinscripcion_media;
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select * into v_media
  from private.preinscripcion_media m
  where m.preinscripcion_id = p_id;

  if not found then
    return jsonb_build_object(
      'found', false,
      'dni_image_data', null,
      'voucher_image_data', null,
      'expires_at', null
    );
  end if;

  return jsonb_build_object(
    'found', true,
    'dni_image_data', v_media.dni_image_data,
    'voucher_image_data', v_media.voucher_image_data,
    'expires_at', v_media.expires_at
  );
end;
$$;

create or replace function public.admin_resolver_preinscripcion(
  p_id uuid,
  p_status text,
  p_student_id uuid default null,
  p_review_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_status not in ('aprobada', 'rechazada') then
    raise exception 'Estado inválido' using errcode = '22023';
  end if;

  update public.preinscripciones
  set status = p_status,
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      approved_student_id = coalesce(p_student_id, approved_student_id),
      review_notes = coalesce(nullif(btrim(coalesce(p_review_notes, '')), ''), review_notes),
      has_dni_photo = false,
      has_payment_voucher = false
  where id = p_id;

  if not found then
    raise exception 'Solicitud no encontrada' using errcode = 'P0002';
  end if;

  -- Privacidad de menores: la foto del DNI y voucher se eliminan apenas se resuelve la solicitud.
  delete from private.preinscripcion_media where preinscripcion_id = p_id;

  return jsonb_build_object(
    'ok', true,
    'id', p_id,
    'status', p_status,
    'media_deleted', true
  );
end;
$$;

revoke all on function public.public_catalogo_inscripcion() from public;
revoke all on function public.enviar_preinscripcion(jsonb, text, text) from public;
revoke all on function public.admin_listar_preinscripciones(text) from public, anon;
revoke all on function public.admin_ver_preinscripcion_media(uuid) from public, anon;
revoke all on function public.admin_resolver_preinscripcion(uuid, text, uuid, text) from public, anon;

grant execute on function public.public_catalogo_inscripcion() to anon, authenticated;
grant execute on function public.enviar_preinscripcion(jsonb, text, text) to anon, authenticated;
grant execute on function public.admin_listar_preinscripciones(text) to authenticated;
grant execute on function public.admin_ver_preinscripcion_media(uuid) to authenticated;
grant execute on function public.admin_resolver_preinscripcion(uuid, text, uuid, text) to authenticated;

commit;
