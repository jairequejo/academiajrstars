-- Horarios para el panel de entrenadores: grupos, horas, años y días sin clase.
-- Ejecutar una vez en Supabase > SQL Editor. Solo lee: no cambia alumnos, horarios ni pagos.
create or replace function public.entrenador_horarios(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
 if private.entrenador_id_from_token(p_token) is null then
  raise exception 'Token de entrenador inválido' using errcode='42501';
 end if;
 return jsonb_build_object(
  'sedes',(select coalesce(jsonb_agg(jsonb_build_object('nombre',s.nombre,'alias',s.alias) order by s.nombre),'[]'::jsonb)
   from public.sedes s where s.is_active is true),
  'grupos',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'sede',s.nombre,'code',g.code,
    'day_pattern',g.day_pattern,'starts_at',g.starts_at,'ends_at',g.ends_at) order by g.starts_at),'[]'::jsonb)
   from public.training_groups g join public.sedes s on s.id=g.sede_id
   where g.is_active is true and s.is_active is true),
  'anios',(select coalesce(jsonb_agg(jsonb_build_object('group_id',c.group_id,'dia',c.dia,'anio',c.anio,
    'tipo',c.tipo,'opcional',c.opcional) order by c.anio),'[]'::jsonb)
   from public.grupo_categorias c join public.training_groups g on g.id=c.group_id where g.is_active is true),
  'sin_clase',(select coalesce(jsonb_agg(jsonb_build_object('fecha',x.fecha,'sede',x.sede,'motivo',x.motivo) order by x.fecha),'[]'::jsonb)
   from public.dias_sin_clase x
   where x.fecha between (now() at time zone 'America/Lima')::date and (now() at time zone 'America/Lima')::date+7)
 );
end;
$$;
revoke all on function public.entrenador_horarios(text) from public;
grant execute on function public.entrenador_horarios(text) to anon, authenticated;
notify pgrst, 'reload schema';
