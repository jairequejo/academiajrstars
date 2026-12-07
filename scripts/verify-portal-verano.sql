-- Ejecutar como propietario en Supabase SQL Editor; todo se revierte al terminar.
begin;
do $test$
declare
 admin_id uuid; result jsonb; sid uuid; before_count int; rejected boolean:=false;
begin
 select user_id into strict admin_id from private.admin_users limit 1;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 -- Habilitar solo durante la transacción para que la prueba sea repetible fuera de diciembre.
 update public.enrollment_promotions set available_from=(now() at time zone 'America/Lima')::date,
 available_until=(now() at time zone 'America/Lima')::date where id='verano_2027_200_uniformes';
 result:=public.admin_inscribir_alumno(
  jsonb_build_object('first_names','PRUEBA','full_name','PRUEBA TRANSACCIONAL TEMPORAL',
   'sede','La Molina','training_group_id',(select id from public.training_groups where code='B'),
   'promotion_id','verano_2027_200_uniformes','tarifa_mensual',80),
  jsonb_build_object('matricula',0,'training_amount',200,'metodo','Efectivo'),
  jsonb_build_object('quiere',true,'tipo','completo','nombre','PRUEBA','numero',10,'monto',0));
 sid:=(result->'student'->>'id')::uuid;
 assert result->'student'->>'valid_until'='2027-02-28', 'Vigencia incorrecta';
 assert result->'student'->>'grupo'='B', 'Grupo incorrecto';
 assert (select count(*) from public.uniform_orders where student_id=sid and amount=0 and is_paid)=2, 'Faltan uniformes';
 assert (select sum(monto) from public.mensualidades where student_id=sid)=200, 'Cobro duplicado';
 assert public.portal_lookup(sid::text)->>'found'='true', 'Portal no encuentra al alumno';
 select count(*) into before_count from public.students;
 begin
  perform public.admin_inscribir_alumno(
   jsonb_build_object('full_name','PRUEBA INVALIDA','sede','La Molina','promotion_id','verano_2027_200_uniformes'),
   jsonb_build_object('matricula',40,'training_amount',200,'metodo','Efectivo'),null);
 exception when others then rejected:=true;
 end;
 assert rejected and before_count=(select count(*) from public.students), 'Fallo de atomicidad';
 result:=public.admin_inscribir_alumno(jsonb_build_object('full_name','PRUEBA MINIMA'),
  jsonb_build_object('matricula',40,'training_amount',0,'metodo','Efectivo'),null);
 assert (result->'student'->>'enrollment_amount')::numeric=40, 'Matrícula regular incorrecta';
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000099',true);
 rejected:=false;
 begin
  perform public.admin_inscribir_alumno('{}','{}',null);
 exception when insufficient_privilege then rejected:=true;
 end;
 assert rejected, 'Un usuario sin permisos logró inscribir';
 assert not has_function_privilege('anon','public.admin_inscribir_alumno(jsonb,jsonb,jsonb)','execute'), 'anon puede inscribir';
 assert not has_table_privilege('anon','public.training_groups','select'), 'anon puede leer catálogo interno';
end;
$test$;
rollback;
select 'PASS: matrícula, promociones, uniformes, portal, permisos y atomicidad. Sin registros de prueba persistidos.' as verification;

