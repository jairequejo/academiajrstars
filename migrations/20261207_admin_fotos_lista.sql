-- Lista en lote las fotos carné de alumnos únicamente para administradores autenticados.
-- Complementa migrations/20261206_student_photos.sql para evitar N+1 consultas en el panel Alumnos.

create or replace function public.admin_fotos_alumnos()
returns table (student_id uuid, image_data text)
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if not private.is_admin() then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;

  return query
  select sp.student_id, sp.image_data
  from private.student_photos sp
  where sp.image_data is not null and length(sp.image_data) > 0;
end;
$$;

revoke all on function public.admin_fotos_alumnos() from public, anon;
grant execute on function public.admin_fotos_alumnos() to authenticated;
