-- Foto carné privada. Aplicar manualmente en Supabase SQL Editor.
-- Requiere private.is_admin() y el registro explícito de administradores.
-- No altera students, sus políticas, ni el portal público.
begin;
create table if not exists private.student_photos (
  student_id uuid primary key references public.students(id) on delete cascade,
  image_data text not null check (image_data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' and length(image_data) <= 250000),
  consent_at timestamptz not null,
  saved_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table private.student_photos enable row level security;
revoke all on table private.student_photos from public, anon, authenticated;

create or replace function public.admin_guardar_foto_alumno(p_student_id uuid, p_foto text, p_consent_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Solo administradores' using errcode = '42501'; end if;
  if p_consent_at is null or p_consent_at > now() + interval '5 minutes' then
    raise exception 'Confirma la autorización del apoderado';
  end if;
  insert into private.student_photos(student_id, image_data, consent_at, saved_by)
  values(p_student_id, p_foto, p_consent_at, auth.uid())
  on conflict(student_id) do update set image_data=excluded.image_data,
    consent_at=excluded.consent_at, saved_by=excluded.saved_by, updated_at=now();
end;
$$;

create or replace function public.admin_foto_alumno(p_student_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Solo administradores' using errcode = '42501'; end if;
  return (select image_data from private.student_photos where student_id=p_student_id);
end;
$$;
revoke all on function public.admin_guardar_foto_alumno(uuid,text,timestamptz) from public, anon;
revoke all on function public.admin_foto_alumno(uuid) from public, anon;
grant execute on function public.admin_guardar_foto_alumno(uuid,text,timestamptz) to authenticated;
grant execute on function public.admin_foto_alumno(uuid) to authenticated;
commit;
