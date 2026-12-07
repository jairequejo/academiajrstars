begin;
alter table public.students alter column enrollment_amount set default 40;
update public.sedes set is_active=false where nombre not in ('La Molina','Las Torrecitas');
update public.sedes set is_active=true where nombre in ('La Molina','Las Torrecitas');

create table public.training_groups (
 id uuid primary key default gen_random_uuid(),
 sede_id uuid not null references public.sedes(id),
 code text not null, day_pattern text not null check(day_pattern in ('LXS','MJS','LMV')),
 turno text not null check(turno in ('mañana','tarde')),
 starts_at time not null, ends_at time not null,
 label text not null, saturday_note text,
 is_active boolean not null default true,
 unique(sede_id,code), check(ends_at=starts_at+interval '1 hour')
);
alter table public.training_groups enable row level security;
revoke all on public.training_groups from public,anon,authenticated;
grant select,insert,update,delete on public.training_groups to authenticated;
create policy training_groups_admin on public.training_groups to authenticated using(private.is_admin()) with check(private.is_admin());
insert into public.training_groups(sede_id,code,day_pattern,turno,starts_at,ends_at,label,saturday_note)
select s.id,v.code,v.days,v.turno,v.starts::time,v.ends::time,v.label,
 case when v.days in ('LXS','MJS') then 'Sábado: 8 a. m. a 12 p. m. · Partidos de práctica con todas las categorías mezcladas.' end
from public.sedes s join (values
 ('La Molina','A','LXS','tarde','15:00','16:00','Lunes y miércoles · 3 a 4 p. m.'),
 ('La Molina','B','LXS','tarde','16:00','17:00','Lunes y miércoles · 4 a 5 p. m.'),
 ('La Molina','C','LXS','tarde','17:00','18:00','Lunes y miércoles · 5 a 6 p. m.'),
 ('La Molina','M1','MJS','mañana','08:00','09:00','Martes y jueves · 8 a 9 a. m.'),
 ('La Molina','M2','MJS','mañana','09:00','10:00','Martes y jueves · 9 a 10 a. m.'),
 ('La Molina','T1','MJS','tarde','15:00','16:00','Martes y jueves · 3 a 4 p. m.'),
 ('La Molina','T2','MJS','tarde','16:00','17:00','Martes y jueves · 4 a 5 p. m.'),
 ('La Molina','T3','MJS','tarde','17:00','18:00','Martes y jueves · 5 a 6 p. m.'),
 ('Las Torrecitas','Y1','LMV','tarde','17:00','18:00','Lunes, miércoles y viernes · 5 a 6 p. m.')
) v(sede,code,days,turno,starts,ends,label) on s.nombre=v.sede;

create table public.enrollment_promotions (
 id text primary key, label text not null,
 amount numeric(10,2) not null check(amount>=0),
 available_from date not null, available_until date not null,
 training_from date not null, training_until date not null,
 uniform_variants text[] not null default '{}',
 includes_enrollment boolean not null default true,
 is_active boolean not null default true,
 check(available_until>=available_from),check(training_until>=training_from)
);
alter table public.enrollment_promotions enable row level security;
revoke all on public.enrollment_promotions from public,anon,authenticated;
grant select,insert,update,delete on public.enrollment_promotions to authenticated;
create policy enrollment_promotions_admin on public.enrollment_promotions to authenticated using(private.is_admin()) with check(private.is_admin());
insert into public.enrollment_promotions values
 ('verano_2027_160_uniforme','Verano: enero y febrero + 1 uniforme completo',160,'2026-12-01','2026-12-31','2027-01-01','2027-02-28',array['rojo_azul'],true,true),
 ('verano_2027_200_uniformes','Verano: enero y febrero + uniformes rojo y salmón completos',200,'2026-12-01','2026-12-31','2027-01-01','2027-02-28',array['rojo_azul','salmon_granate'],true,true),
 ('verano_2027_160','Verano: enero y febrero sin uniforme',160,'2027-01-01','2027-02-28','2027-01-01','2027-02-28','{}',true,true);
alter table public.students add column training_group_id uuid references public.training_groups(id);
alter table public.students add column enrollment_plan jsonb;
-- Vincular solo coincidencias inequívocas; no reasignar alumnos a otro horario.
update public.students s set training_group_id=g.id
from public.training_groups g join public.sedes b on b.id=g.sede_id
where s.training_group_id is null and s.sede=b.nombre and s.grupo=g.code and s.horario=g.day_pattern;

CREATE OR REPLACE FUNCTION public.portal_lookup(p_query text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sid uuid;
  v_student jsonb;
  v_att jsonb;
  v_bio jsonb;
begin
  if p_query is null or length(btrim(p_query)) < 8 then
    return jsonb_build_object('found', false);
  end if;

  select c.student_id into v_sid
  from public.credentials c
  where c.is_active is true and c.code = p_query
  limit 1;

  if v_sid is null and p_query like 'JRS:%' then
    select c.student_id into v_sid
    from public.credentials c
    where c.is_active is true
      and c.code like ('JRS:' || split_part(p_query, ':', 2) || ':%')
    limit 1;
  end if;

  if v_sid is null then
    if p_query ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select s.id into v_sid
      from public.students s
      where s.id = p_query::uuid and s.is_active is true
      limit 1;
    else
      select s.id into v_sid
      from public.students s
      where s.dni = p_query and s.is_active is true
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
    'horario', s.horario,
    'sede', s.sede,
    'batido_credits', coalesce(s.batido_credits, 0),
    'grupo', s.grupo,
    'categoria', s.categoria,
    'turno', s.turno,
    'foto_url', (select sp.image_data from private.student_photos sp where sp.student_id=s.id and sp.consent_at is not null),
    'training_group', (select jsonb_build_object('label',g.label,'saturday_note',g.saturday_note) from public.training_groups g where g.id=s.training_group_id),
    'is_active', s.is_active
  ) into v_student
  from public.students s
  where s.id = v_sid and s.is_active is true;

  if v_student is null then
    return jsonb_build_object('found', false);
  end if;

  select coalesce(
    jsonb_agg(jsonb_build_object('created_at', a.created_at) order by a.created_at desc),
    '[]'::jsonb
  )
  into v_att
  from public.attendance a
  where a.student_id = v_sid
    and a.created_at >= date_trunc('year', now());

  -- Se devuelve la fila completa en jsonb (menos id y student_id) para no
  -- depender de columnas de medición que puedan variar entre entornos.
  select coalesce(
    jsonb_agg((to_jsonb(b) - 'id' - 'student_id') order by b.created_at desc),
    '[]'::jsonb
  )
  into v_bio
  from (
    select *
    from public.biometria
    where student_id = v_sid
    order by created_at desc
    limit 12
  ) b;

  return jsonb_build_object(
    'found', true,
    'student', v_student,
    'attendance', v_att,
    'biometria', v_bio
  );
end;
$function$;

revoke all on function public.portal_lookup(text) from public;
grant execute on function public.portal_lookup(text) to anon,authenticated;

create or replace function public.admin_inscribir_alumno(p_student jsonb,p_payment jsonb,p_uniform jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v_student public.students; v_group public.training_groups; v_plan public.enrollment_promotions;
 v_today date := (now() at time zone 'America/Lima')::date;
 v_start date; v_end date; v_mat numeric; v_training numeric; v_fee numeric;
 v_uniform numeric:=0; v_variant text; v_code text; v_name text; v_number smallint;
 v_plan_id text:=nullif(p_student->>'promotion_id',''); v_snapshot jsonb;
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 if nullif(btrim(p_student->>'full_name'),'') is null then raise exception 'Indica el nombre del alumno'; end if;
 if not exists(select 1 from public.sedes where nombre=p_student->>'sede' and is_active) then raise exception 'Selecciona Bosque o Yecilu'; end if;
 if nullif(p_student->>'training_group_id','') is not null then
   select g.* into strict v_group from public.training_groups g join public.sedes s on s.id=g.sede_id
   where g.id=(p_student->>'training_group_id')::uuid and g.is_active and s.is_active and s.nombre=p_student->>'sede';
 end if;
 v_fee:=coalesce((p_student->>'tarifa_mensual')::numeric,80);
 v_mat:=coalesce((p_payment->>'matricula')::numeric,40);
 v_training:=coalesce((p_payment->>'training_amount')::numeric,0);
 v_start:=coalesce(nullif(p_payment->>'fecha_inicio','')::date,v_today);
 v_end:=(date_trunc('month',v_start)+interval '1 month - 1 day')::date;
 if v_fee<0 or v_mat<0 or v_training<0 then raise exception 'Los importes no pueden ser negativos'; end if;
 if v_plan_id is not null then
   select * into strict v_plan from public.enrollment_promotions
   where id=v_plan_id and is_active and v_today between available_from and available_until;
   if v_mat<>0 or v_training<>v_plan.amount then raise exception 'La promoción incluye matrícula y debe cobrarse por su importe completo'; end if;
   v_start:=v_plan.training_from; v_end:=v_plan.training_until;
   v_snapshot:=to_jsonb(v_plan)||jsonb_build_object('purchased_at',now());
 end if;
 v_name:=coalesce(nullif(btrim(p_uniform->>'nombre'),''),split_part(p_student->>'full_name',' ',1));
 v_number:=nullif(p_uniform->>'numero','')::smallint;
 if v_plan_id is not null and cardinality(v_plan.uniform_variants)>0 then
   if v_number is null then raise exception 'Indica el dorsal para los uniformes incluidos'; end if;
 elsif coalesce((p_uniform->>'quiere')::boolean,false) and v_plan_id is null then
   v_uniform:=coalesce((p_uniform->>'monto')::numeric,0);
   if v_uniform<0 then raise exception 'El precio del uniforme no puede ser negativo'; end if;
 end if;
 insert into public.students(first_names,last_names,full_name,dni,fecha_nacimiento,parent_name,parent_phone,parent_phone_secondary,notes,
   sede,horario,turno,grupo,categoria,tarifa_mensual,enrollment_amount,valid_until,is_active,training_group_id,enrollment_plan)
 values(p_student->>'first_names',nullif(p_student->>'last_names',''),p_student->>'full_name',nullif(p_student->>'dni',''),
   nullif(p_student->>'fecha_nacimiento','')::date,nullif(p_student->>'parent_name',''),nullif(p_student->>'parent_phone',''),
   nullif(p_student->>'parent_phone_secondary',''),nullif(p_student->>'notes',''),p_student->>'sede',
   coalesce(v_group.day_pattern,nullif(p_student->>'horario',''),'Por asignar'),coalesce(v_group.turno,p_student->>'turno'),
   coalesce(v_group.code,p_student->>'grupo'),p_student->>'categoria',v_fee,v_mat,v_end,true,v_group.id,v_snapshot)
 returning * into v_student;
 v_code:='STU-'||encode(extensions.gen_random_bytes(24),'hex');
 insert into public.credentials(student_id,code,is_active) values(v_student.id,v_code,true);
 if v_mat+v_training>0 then
   insert into public.mensualidades(student_id,monto,metodo_pago,fecha_inicio,fecha_vencimiento)
   values(v_student.id,v_mat+v_training,p_payment->>'metodo',v_start,v_end);
 end if;
 if v_plan_id is not null then
   foreach v_variant in array v_plan.uniform_variants loop
     insert into public.uniform_orders(student_id,dorsal_name,dorsal_number,uniform_type,color_variant,amount,is_paid,paid_at,status,notes)
     values(v_student.id,v_name,v_number,'completo',v_variant,0,true,now(),'pendiente','Incluido en promoción: '||v_plan.label);
   end loop;
 elsif coalesce((p_uniform->>'quiere')::boolean,false) then
   insert into public.uniform_orders(student_id,dorsal_name,dorsal_number,uniform_type,color_variant,amount,is_paid,status)
   values(v_student.id,v_name,v_number,coalesce(p_uniform->>'tipo','completo'),'salmon_granate',v_uniform,v_uniform>0,'pendiente');
 end if;
 return jsonb_build_object('student',to_jsonb(v_student),'code',v_code,'plan',v_snapshot,'fecha_inicio',v_start,'fecha_vencimiento',v_end);
end;
$fn$;
revoke all on function public.admin_inscribir_alumno(jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.admin_inscribir_alumno(jsonb,jsonb,jsonb) to authenticated;
commit;
