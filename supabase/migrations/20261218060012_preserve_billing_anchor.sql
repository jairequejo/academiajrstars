-- Preserve the existing billing anchor; clamp calendar months without resetting arrears to today.
begin;
CREATE OR REPLACE FUNCTION public.admin_registrar_mensualidad(p_student_id uuid, p_months integer, p_total numeric, p_method text, p_expected_valid_until date, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_payload jsonb := jsonb_build_object('student_id',p_student_id,'months',p_months,'total',p_total,'method',p_method,'expected',p_expected_valid_until);
 v_cached jsonb; v_student public.students%rowtype;
 v_method text := private.audit_payment_method(p_method);
 v_today date := (now() at time zone 'America/Lima')::date;
 v_start date; v_end date; v_each numeric; v_amount numeric; v_i integer;
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 if p_months is null or p_months<1 or p_months>12 or p_total is null or p_total::text in ('NaN','Infinity','-Infinity') or p_total<0 or p_total<>round(p_total,2) or v_method is null or (v_method='Becado' and p_total<>0) then
  raise exception 'Meses, importe o método inválidos' using errcode='22023';
 end if;
 v_cached := private.admin_operation_cached(p_request_id,'mensualidad',v_payload);
 if v_cached is not null then return v_cached; end if;
 select * into v_student from public.students where id=p_student_id for update;
 if not found then raise exception 'Alumno no encontrado' using errcode='22023'; end if;
 if v_student.valid_until is distinct from p_expected_valid_until then raise exception 'La vigencia cambió. Actualiza antes de cobrar.' using errcode='40001'; end if;
 v_start := coalesce(v_student.valid_until,(v_student.created_at at time zone 'America/Lima')::date,v_today);
 v_each := trunc(p_total/p_months,2);
 for v_i in 1..p_months loop
  v_end := (v_start+interval '1 month')::date;
  v_amount := case when v_i=p_months then p_total-v_each*(p_months-1) else v_each end;
  insert into public.mensualidades(student_id,monto,metodo_pago,fecha_inicio,fecha_vencimiento)
  values(p_student_id,v_amount,v_method,v_start,v_end);
  v_start:=v_end;
 end loop;
 update public.students set valid_until=v_end where id=p_student_id;
 return private.admin_operation_store(p_request_id,'mensualidad',v_payload,jsonb_build_object('valid_until',v_end,'months',p_months,'total',p_total));
end; $function$
;
notify pgrst,'reload schema';
commit;
