-- Mantiene la inscripción con datos mínimos y rechaza sedes desactivadas.
begin;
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
 if nullif(p_student->>'sede','') is not null and not exists(select 1 from public.sedes where nombre=p_student->>'sede' and is_active) then raise exception 'Selecciona Bosque o Yecilu'; end if;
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
