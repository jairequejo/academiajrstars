-- Eliminación permanente de alumno (solo errores de registro), borrado de foto carné y borrado de pedidos de uniforme.
begin;

-- Habilitar DELETE para admins en uniform_orders (en 20260915 solo tenía select/insert/update)
grant delete on table public.uniform_orders to authenticated;
drop policy if exists uniform_orders_admin_delete on public.uniform_orders;
create policy uniform_orders_admin_delete
  on public.uniform_orders
  for delete to authenticated
  using (private.is_admin());

create or replace function public.admin_eliminar_pedido_uniforme(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_student_id uuid;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  if p_order_id is null then
    raise exception 'ID de pedido requerido' using errcode = '22023';
  end if;

  delete from public.uniform_orders
  where id = p_order_id
  returning id, student_id into v_id, v_student_id;

  if not found then
    raise exception 'Pedido de uniforme no encontrado' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'student_id', v_student_id
  );
end;
$$;

create or replace function public.admin_eliminar_alumno(p_student_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_tbl text;
  v_col text;
  v_type text;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  if p_student_id is null then
    raise exception 'ID de alumno requerido' using errcode = '22023';
  end if;

  select s.full_name into v_name
  from public.students s
  where s.id = p_student_id;

  if not found then
    raise exception 'Alumno no encontrado' using errcode = 'P0002';
  end if;

  -- Tablas con RESTRICT o referencias directas al alumno
  if to_regclass('public.uniform_orders') is not null then
    delete from public.uniform_orders where student_id = p_student_id;
  end if;
  if to_regclass('public.student_debts') is not null then
    delete from public.student_debts where student_id = p_student_id;
  end if;
  if to_regclass('public.credit_movements') is not null then
    delete from public.credit_movements where student_id = p_student_id;
  end if;
  if to_regclass('public.mensualidades') is not null then
    delete from public.mensualidades where student_id = p_student_id;
  end if;
  if to_regclass('public.attendance') is not null then
    delete from public.attendance where student_id = p_student_id;
  end if;
  if to_regclass('public.biometria') is not null then
    delete from public.biometria where student_id = p_student_id;
  end if;
  if to_regclass('public.credentials') is not null then
    delete from public.credentials where student_id = p_student_id;
  end if;
  if to_regclass('public.historial_notificaciones') is not null then
    delete from public.historial_notificaciones where alumno_id = p_student_id;
  end if;
  if to_regclass('private.student_photos') is not null then
    delete from private.student_photos where student_id = p_student_id;
  end if;
  if to_regclass('public.preinscripciones') is not null then
    update public.preinscripciones
    set approved_student_id = null
    where approved_student_id = p_student_id;
  end if;

  foreach v_tbl in array array['batido_canjes', 'deudas', 'transacciones'] loop
    if to_regclass('public.' || v_tbl) is not null then
      for v_col, v_type in
        select c.column_name::text, c.data_type::text
        from information_schema.columns c
        where c.table_schema = 'public'
          and c.table_name = v_tbl
          and c.column_name in ('student_id', 'alumno_id')
      loop
        if v_type = 'uuid' then
          execute format('delete from public.%I where %I = $1', v_tbl, v_col)
            using p_student_id;
        else
          execute format('delete from public.%I where %I::text = $1::text', v_tbl, v_col)
            using p_student_id;
        end if;
      end loop;
    end if;
  end loop;

  delete from public.students where id = p_student_id;

  return jsonb_build_object(
    'ok', true,
    'id', p_student_id,
    'full_name', v_name
  );
end;
$$;

create or replace function public.admin_eliminar_foto_alumno(p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  if p_student_id is null then
    raise exception 'ID de alumno requerido' using errcode = '22023';
  end if;

  delete from private.student_photos where student_id = p_student_id;
end;
$$;

revoke all on function public.admin_eliminar_pedido_uniforme(uuid) from public, anon;
revoke all on function public.admin_eliminar_alumno(uuid) from public, anon;
revoke all on function public.admin_eliminar_foto_alumno(uuid) from public, anon;
grant execute on function public.admin_eliminar_pedido_uniforme(uuid) to authenticated;
grant execute on function public.admin_eliminar_alumno(uuid) to authenticated;
grant execute on function public.admin_eliminar_foto_alumno(uuid) to authenticated;

-- ── REPARACIÓN DE ENTRENADORES Y ROTAR ENLACE (FIX 400 Bad Request) ─────────
create extension if not exists pgcrypto with schema extensions;

alter table public.entrenadores
  add column if not exists token_hash text,
  add column if not exists last_used_at timestamptz;

create unique index if not exists entrenadores_token_hash_key
  on public.entrenadores (token_hash)
  where token_hash is not null;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'entrenadores'
      and column_name = 'token'
  ) then
    execute 'alter table public.entrenadores alter column token drop default';
    execute 'alter table public.entrenadores alter column token drop not null';
    execute $sql$
      update public.entrenadores
      set token_hash = encode(extensions.digest(convert_to(token, 'UTF8'), 'sha256'::text), 'hex')
      where token is not null
        and length(btrim(token)) > 0
        and token_hash is null
    $sql$;
    execute 'update public.entrenadores set token = null where token is not null';
  end if;
end;
$$;

do $$
declare
  v_fn regprocedure;
begin
  for v_fn in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'verify_entrenador_access',
        'admin_create_entrenador',
        'admin_rotate_entrenador_access'
      )
  loop
    execute format('drop function if exists %s', v_fn);
  end loop;
end;
$$;

create or replace function public.verify_entrenador_access(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
  v_nombre text;
  v_hash text;
begin
  if p_token is null or length(p_token) < 20 then
    return jsonb_build_object('valid', false);
  end if;

  v_hash := encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'::text), 'hex');

  select e.id::text, e.nombre
  into v_id, v_nombre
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

  return jsonb_build_object('valid', true, 'nombre', v_nombre);
end;
$$;

create or replace function public.admin_create_entrenador(p_nombre text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
  v_hash text;
  v_id text;
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then
    raise exception 'Nombre inválido' using errcode = '22023';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'::text), 'hex');

  insert into public.entrenadores (nombre, token_hash, is_active)
  values (trim(p_nombre), v_hash, true)
  returning id::text into v_id;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'entrenadores'
      and column_name = 'token'
  ) then
    execute 'update public.entrenadores set token = null where id::text = $1 and token is not null' using v_id;
  end if;

  return jsonb_build_object('id', v_id, 'token', v_token);
end;
$$;

create or replace function public.admin_rotate_entrenador_access(p_entrenador_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text := nullif(btrim(coalesce(p_entrenador_id, '')), '');
  v_token text;
  v_hash text;
begin
  if not private.is_admin() then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_id is null then
    raise exception 'ID de entrenador requerido' using errcode = '22023';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'::text), 'hex');

  update public.entrenadores
  set token_hash = v_hash,
      is_active = true
  where id::text = v_id;

  if not found then
    raise exception 'Entrenador no encontrado' using errcode = 'P0002';
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'entrenadores'
      and column_name = 'token'
  ) then
    execute 'update public.entrenadores set token = null where id::text = $1 and token is not null' using v_id;
  end if;

  return jsonb_build_object('token', v_token);
end;
$$;

revoke all on function public.verify_entrenador_access(text) from public;
revoke all on function public.admin_create_entrenador(text) from public, anon;
revoke all on function public.admin_rotate_entrenador_access(text) from public, anon;
grant execute on function public.verify_entrenador_access(text) to anon, authenticated;
grant execute on function public.admin_create_entrenador(text) to authenticated;
grant execute on function public.admin_rotate_entrenador_access(text) to authenticated;

do $$
declare
  v_fn regprocedure;
begin
  if exists (
    select 1
    from pg_catalog.pg_namespace
    where nspname = 'private'
  ) then
    for v_fn in
      select p.oid::regprocedure
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private'
        and p.proname = 'entrenador_id_from_token'
        and (
          p.oid::regprocedure::text <> 'private.entrenador_id_from_token(text)'
          or coalesce(p.proargnames, array[]::text[]) <> array['p_token']
        )
    loop
      execute format('drop function if exists %s', v_fn);
    end loop;

    execute $fn$
      create or replace function private.entrenador_id_from_token(p_token text)
      returns text
      language plpgsql
      stable
      security definer
      set search_path = ''
      as $body$
      declare
        v_id text;
        v_hash text;
      begin
        if p_token is null or length(p_token) < 20 then
          return null;
        end if;

        v_hash := encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'::text), 'hex');

        select e.id::text
        into v_id
        from public.entrenadores e
        where e.is_active is true
          and e.token_hash = v_hash
        limit 1;

        return v_id;
      end;
      $body$;
    $fn$;

    execute 'revoke all on function private.entrenador_id_from_token(text) from public, anon, authenticated';
  end if;
end;
$$;

commit;
