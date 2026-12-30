-- Horarios por año de nacimiento: qué años entrenan en cada grupo y cada día,
-- y si es Formativo o Competencia. Carga las hojas de El Bosque (Ma-Ju-Sá y Lu-Mi).
-- Ejecutar una vez en Supabase > SQL Editor. No borra alumnos, asistencias ni pagos.
-- Si se repite, no pisa lo que ya se haya cambiado desde el panel.
begin;

create table if not exists public.grupo_categorias (
  group_id uuid not null references public.training_groups(id) on delete cascade,
  dia smallint not null check (dia between 0 and 6), -- 0 = domingo
  anio smallint not null check (anio between 1990 and 2050),
  tipo text not null default 'formativo' check (tipo in ('formativo', 'competencia', 'partido')),
  opcional boolean not null default false, -- doble raya en la hoja: a veces viene alguno
  primary key (group_id, dia, anio)
);

alter table public.grupo_categorias enable row level security;
revoke all on public.grupo_categorias from public, anon, authenticated;
grant select on public.grupo_categorias to authenticated;
drop policy if exists grupo_categorias_admin on public.grupo_categorias;
create policy grupo_categorias_admin on public.grupo_categorias
  for select to authenticated using (private.is_admin());

-- Guarda un cuadro del horario (o varios días iguales a la vez).
-- «grupo» viene solo cuando se agrega o se quita un día, y usa la función de siempre.
create or replace function public.admin_guardar_categorias(p_datos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 v_id uuid := nullif(p_datos->>'grupo_id','')::uuid;
 v_dias integer[];
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 perform 1 from public.training_groups where id=v_id and is_active is true for update;
 if not found then raise exception 'Ese grupo ya no existe.' using errcode='22023'; end if;
 select array_agg(distinct x.d::integer) into v_dias
 from jsonb_array_elements_text(coalesce(p_datos->'dias','[]'::jsonb)) x(d);
 if v_dias is null then raise exception 'Elige al menos un día.' using errcode='22023'; end if;

 if jsonb_typeof(p_datos->'grupo')='object' then
  if (p_datos->'grupo'->>'id')::uuid is distinct from v_id then raise exception 'Ese grupo no coincide.' using errcode='22023'; end if;
  perform public.admin_guardar_grupo(p_datos->'grupo');
 end if;

 delete from public.grupo_categorias where group_id=v_id and dia=any(v_dias);
 insert into public.grupo_categorias(group_id,dia,anio,tipo,opcional)
 select v_id,d.dia,a.anio,
  case when d.dia=6 then 'partido' else coalesce(nullif(a.tipo,'partido'),'formativo') end,
  coalesce(a.opcional,false)
 from unnest(v_dias) d(dia)
 cross join (select distinct on (y.anio) y.anio,y.tipo,y.opcional
  from jsonb_to_recordset(coalesce(p_datos->'anios','[]'::jsonb)) y(anio smallint,tipo text,opcional boolean)
  order by y.anio) a;
 return jsonb_build_object('ok',true);
end;
$$;
revoke all on function public.admin_guardar_categorias(jsonb) from public,anon;
grant execute on function public.admin_guardar_categorias(jsonb) to authenticated;

-- ── Las dos hojas de El Bosque ──
do $$
declare
 v_sede public.sedes%rowtype;
 v_faltan text;
 r record;
begin
 select * into v_sede from public.sedes where nombre='La Molina'; -- así se llama El Bosque en la base
 if not found then raise exception 'No se encontró la sede El Bosque (La Molina). No se cambió nada.'; end if;

 -- Los grupos deben seguir a la hora de la hoja; si alguno cambió, no se toca nada.
 select string_agg(h.code||' ('||h.de||')', ', ') into v_faltan
 from (values ('M1','08:00'),('M2','09:00'),('T1','15:00'),('T2','16:00'),('T3','17:00'),('A','15:00'),('B','16:00')) h(code,de)
 where not exists (select 1 from public.training_groups g
  where g.sede_id=v_sede.id and g.code=h.code and g.starts_at=h.de::time and g.is_active);
 if v_faltan is not null then raise exception 'Estos grupos no están o cambiaron de hora: %. No se cambió nada.', v_faltan; end if;

 if exists (select 1 from public.grupo_categorias c join public.training_groups g on g.id=c.group_id where g.sede_id=v_sede.id) then
  raise notice 'El Bosque ya tenía años cargados: se dejan como están.';
  return;
 end if;

 insert into public.grupo_categorias(group_id,dia,anio,tipo,opcional)
 select g.id,d.dia,a.anio,h.tipo,h.opcional
 from (values
  -- Hoja 1: martes (2), jueves (4) y sábado (6)
  ('M1', array[2,4], array[2010,2011,2012,2013,2014], 'formativo',   false),
  ('M1', array[6],   array[2010,2011,2012,2013,2014], 'partido',     false),
  ('M2', array[2,4], array[2015,2016,2017],           'formativo',   false),
  ('M2', array[2,4], array[2018],                     'formativo',   true),
  ('M2', array[6],   array[2015,2016],                'partido',     false),
  ('T1', array[2,4], array[2021,2022],                'formativo',   false),
  ('T1', array[2,4], array[2019,2020],                'competencia', false),
  ('T1', array[6],   array[2019,2020,2021,2022],      'partido',     false),
  ('T2', array[2,4], array[2017,2018],                'competencia', false),
  ('T2', array[2,4], array[2015,2016],                'formativo',   false),
  ('T2', array[6],   array[2015,2016,2017,2018],      'partido',     false),
  ('T3', array[2,4], array[2010,2011,2012,2013,2014], 'formativo',   false),
  -- Hoja 2: lunes (1) y miércoles (3)
  ('A',  array[1,3], array[2015,2016],                'competencia', false),
  ('B',  array[1,3], array[2017,2018],                'formativo',   false)
 ) h(code,dias,anios,tipo,opcional)
 join public.training_groups g on g.sede_id=v_sede.id and g.code=h.code
 cross join lateral unnest(h.dias) d(dia)
 cross join lateral unnest(h.anios) a(anio);

 -- La X del sábado: T3, A y B dejan de tener clase ese día, también para sus alumnos.
 for r in
  select g.id,g.code,g.day_pattern as antes,n.nuevo
  from (values ('T3','Ma-Ju'),('A','Lu-Mi'),('B','Lu-Mi')) n(code,nuevo)
  join public.training_groups g on g.sede_id=v_sede.id and g.code=n.code
 loop
  update public.students set horario=r.nuevo,training_group_id=r.id
  where training_group_id=r.id
   or (training_group_id is null and sede=v_sede.nombre and grupo=r.code and horario=r.antes);
  update public.preinscripciones set horario=r.nuevo where training_group_id=r.id and status='pendiente';
  update public.training_groups set day_pattern=r.nuevo,saturday_note=null where id=r.id;
 end loop;

 update public.training_groups set saturday_note='Sábado: partidos de práctica por año de nacimiento.'
 where sede_id=v_sede.id and code in ('M1','M2','T1','T2');
end;
$$;

commit;
notify pgrst, 'reload schema';

-- Para revisar: así quedó cada cuadro.
select g.code as grupo, to_char(g.starts_at,'HH24:MI') as hora,
 (array['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'])[c.dia+1] as dia, c.tipo,
 string_agg(c.anio::text||case when c.opcional then ' (opcional)' else '' end, ', ' order by c.anio) as anios
from public.grupo_categorias c join public.training_groups g on g.id=c.group_id
group by g.code,g.starts_at,c.dia,c.tipo order by c.dia,g.starts_at,c.tipo;
