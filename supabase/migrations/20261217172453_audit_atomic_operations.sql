-- Full-route audit: authenticated atomic money/credit operations and strict credential lookup.
begin;
create table if not exists private.admin_operation_requests (
 actor_id uuid not null, request_id uuid not null, kind text not null,
 payload jsonb not null, result jsonb not null, created_at timestamptz not null default now(),
 primary key(actor_id, request_id)
);
alter table private.admin_operation_requests enable row level security;
revoke all on private.admin_operation_requests from public,anon,authenticated;
create or replace function private.admin_operation_cached(p_request_id uuid,p_kind text,p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_record private.admin_operation_requests%rowtype;
begin
 if p_request_id is null then raise exception 'Identificador de operación requerido' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_request_id::text,42));
 select * into v_record from private.admin_operation_requests where actor_id=auth.uid() and request_id=p_request_id;
 if found then
  if v_record.kind<>p_kind or v_record.payload is distinct from p_payload then raise exception 'Identificador ya usado con otros datos' using errcode='22023'; end if;
  return v_record.result;
 end if;
 return null;
end; $$;
create or replace function private.admin_operation_store(p_request_id uuid,p_kind text,p_payload jsonb,p_result jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 insert into private.admin_operation_requests(actor_id,request_id,kind,payload,result) values(auth.uid(),p_request_id,p_kind,p_payload,p_result);
 return p_result;
end; $$;
create or replace function private.audit_payment_method(p_method text)
returns text language plpgsql immutable security invoker set search_path='' as $$
begin
 return case lower(btrim(p_method)) when 'efectivo' then 'Efectivo' when 'yape' then 'Yape' when 'plin' then 'Plin'
 when 'transferencia' then 'Transferencia' when 'tarjeta' then 'Tarjeta' when 'becado' then 'Becado'
 else null end;
end; $$;
revoke all on function private.admin_operation_cached(uuid,text,jsonb) from public,anon,authenticated;
revoke all on function private.admin_operation_store(uuid,text,jsonb,jsonb) from public,anon,authenticated;
revoke all on function private.audit_payment_method(text) from public,anon,authenticated;

create or replace function public.admin_registrar_mensualidad(
 p_student_id uuid,p_months integer,p_total numeric,p_method text,p_expected_valid_until date,p_request_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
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
 v_start := greatest(coalesce(v_student.valid_until,v_today),v_today);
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
end; $$;

create or replace function public.admin_abonar_deuda(
 p_debt_id uuid,p_amount numeric,p_method text,p_record_mensualidad boolean,p_notes text,p_expected_paid numeric,p_request_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_payload jsonb := jsonb_build_object('debt_id',p_debt_id,'amount',p_amount,'method',p_method,'record',p_record_mensualidad,'notes',p_notes,'expected',p_expected_paid);
 v_cached jsonb; v_debt public.student_debts%rowtype;
 v_method text := private.audit_payment_method(p_method);
 v_paid numeric; v_remaining numeric;
 v_today date := (now() at time zone 'America/Lima')::date;
 v_exp date;
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount<>round(p_amount,2) or v_method is null or v_method='Becado' or length(coalesce(p_notes,''))>1000 then raise exception 'Importe, método o nota inválidos' using errcode='22023'; end if;
 v_cached:=private.admin_operation_cached(p_request_id,'abono',v_payload);
 if v_cached is not null then return v_cached; end if;
 select * into v_debt from public.student_debts where id=p_debt_id for update;
 if not found or v_debt.status in ('pagado','anulado') then raise exception 'Deuda no disponible' using errcode='22023'; end if;
 if v_debt.paid_amount is distinct from p_expected_paid then raise exception 'El abono cambió. Actualiza antes de continuar.' using errcode='40001'; end if;
 if p_amount>v_debt.remaining_amount then raise exception 'El abono supera el saldo pendiente' using errcode='22023'; end if;
 v_paid:=v_debt.paid_amount+p_amount;
 update public.student_debts set paid_amount=v_paid,
  status=case when v_paid>=total_amount then 'pagado' else 'parcial' end,
  paid_at=case when v_paid>=total_amount then now() else null end,
  notes=case when btrim(coalesce(p_notes,''))='' then notes else concat_ws(E'\n',nullif(notes,''),p_notes) end
 where id=p_debt_id returning remaining_amount into v_remaining;
 if coalesce(p_record_mensualidad,false) then
  select coalesce(valid_until,v_today) into v_exp from public.students where id=v_debt.student_id;
  insert into public.mensualidades(student_id,monto,metodo_pago,fecha_inicio,fecha_vencimiento)
  values(v_debt.student_id,p_amount,v_method,v_today,v_exp);
 end if;
 return private.admin_operation_store(p_request_id,'abono',v_payload,jsonb_build_object('paid_amount',v_paid,'remaining_amount',v_remaining,'settled',v_remaining=0));
end; $$;

create or replace function public.admin_caja_consultar_atleta(p_code text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_sid uuid; v_student jsonb; v_code text := btrim(coalesce(p_code,''));
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 if length(v_code)<1 or length(v_code)>2048 then return null; end if;
 select r.student_id into v_sid from private.resolve_credential(v_code) r limit 1;
 if v_sid is null and v_code not like 'JRS:%' then
  select id into v_sid from public.students where dni=v_code or upper(codigo_legacy)=upper(v_code) limit 1;
 end if;
 select jsonb_build_object('id',id,'full_name',full_name,'batido_credits',coalesce(batido_credits,0),'is_active',is_active) into v_student from public.students where id=v_sid;
 return v_student;
end; $$;

create or replace function public.admin_caja_canjear_batido(p_student_id uuid,p_product text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_payload jsonb:=jsonb_build_object('student_id',p_student_id,'product',p_product);
 v_cached jsonb; v_student public.students%rowtype; v_balance integer;
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 if p_product is null or p_product not in ('Fresa','Plátano','Verde') then raise exception 'Producto inválido' using errcode='22023'; end if;
 v_cached:=private.admin_operation_cached(p_request_id,'canje',v_payload);
 if v_cached is not null then return v_cached; end if;
 select * into v_student from public.students where id=p_student_id for update;
 if not found or v_student.is_active is not true then raise exception 'Alumno no disponible' using errcode='22023'; end if;
 if coalesce(v_student.batido_credits,0)<1 then raise exception 'Saldo insuficiente' using errcode='22023'; end if;
 v_balance:=v_student.batido_credits-1;
 update public.students set batido_credits=v_balance where id=p_student_id;
 insert into public.credit_movements(student_id,delta,movement_type,concept,balance_after,created_by)
 values(p_student_id,-1,'canje',p_product,v_balance,auth.uid());
 return private.admin_operation_store(p_request_id,'canje',v_payload,jsonb_build_object('ok',true,'balance',v_balance,'product',p_product));
end; $$;

create or replace function public.admin_marcar_asistencia(p_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_sid uuid; v_cid uuid; v_student public.students%rowtype; v_time timestamptz;
 v_today date:=(now() at time zone 'America/Lima')::date;
 v_start timestamptz:=v_today::timestamp at time zone 'America/Lima';
 v_code text:=btrim(coalesce(p_code,''));
begin
 if auth.uid() is null or not private.is_admin() then raise exception 'Solo administradores' using errcode='42501'; end if;
 if length(v_code)<1 or length(v_code)>2048 then raise exception 'Código inválido' using errcode='22023'; end if;
 select r.student_id,r.credential_id into v_sid,v_cid from private.resolve_credential(v_code) r limit 1;
 if v_sid is null and v_code not like 'JRS:%' then select id into v_sid from public.students where dni=v_code or upper(codigo_legacy)=upper(v_code) limit 1; end if;
 select * into v_student from public.students where id=v_sid;
 if not found then return jsonb_build_object('status','no_encontrado','message','Credencial no encontrada'); end if;
 if v_student.is_active is not true then return jsonb_build_object('status','inactivo','student_name',v_student.full_name,'message','Alumno inactivo'); end if;
 if v_student.valid_until<v_today-15 then return jsonb_build_object('status','debe','student_name',v_student.full_name,'message','Mensualidad fuera del plazo de 15 días. Revisa el pago.'); end if;
 perform pg_advisory_xact_lock(hashtextextended(v_sid::text||v_today::text,0));
 select created_at into v_time from public.attendance where student_id=v_sid and created_at>=v_start and created_at<v_start+interval '1 day' limit 1;
 if found then return jsonb_build_object('status','duplicado','student_name',v_student.full_name,'message','Ya tiene asistencia hoy','time',v_time); end if;
 insert into public.attendance(student_id,credential_id,created_at,source,tenant_id) values(v_sid,v_cid,now(),'scanner',v_student.tenant_id) returning created_at into v_time;
 return jsonb_build_object('status','ok','student_name',v_student.full_name,'message','Asistencia de hoy registrada','time',v_time);
end; $$;

revoke all on function public.admin_registrar_mensualidad(uuid,integer,numeric,text,date,uuid) from public,anon;
revoke all on function public.admin_abonar_deuda(uuid,numeric,text,boolean,text,numeric,uuid) from public,anon;
revoke all on function public.admin_caja_consultar_atleta(text) from public,anon;
revoke all on function public.admin_caja_canjear_batido(uuid,text,uuid) from public,anon;
revoke all on function public.admin_marcar_asistencia(text) from public,anon;
grant execute on function public.admin_registrar_mensualidad(uuid,integer,numeric,text,date,uuid) to authenticated;
grant execute on function public.admin_abonar_deuda(uuid,numeric,text,boolean,text,numeric,uuid) to authenticated;
grant execute on function public.admin_caja_consultar_atleta(text) to authenticated;
grant execute on function public.admin_caja_canjear_batido(uuid,text,uuid) to authenticated;
grant execute on function public.admin_marcar_asistencia(text) to authenticated;

-- Exact JRS matching prevents short-id suffix/signature substitution.
CREATE OR REPLACE FUNCTION private.resolve_credential(p_code text)
 RETURNS TABLE(student_id uuid, credential_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_code is null or length(btrim(p_code)) = 0 or length(p_code)>2048 then
    return;
  end if;

  if p_code ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return query
      select s.id, null::uuid
      from public.students s
      where s.id = p_code::uuid
      limit 1;
    if found then return; end if;
  end if;

  if p_code ~* '^[0-9a-f]{8}$' then
    return query
      select s.id, null::uuid
      from public.students s
      where s.id::text ilike (p_code || '%')
      limit 1;
    if found then return; end if;
  end if;

return query
    select c.student_id, c.id
    from public.credentials c
    where c.is_active is true
      and c.code = p_code
    limit 1;
end;
$function$
;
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
  if p_query is null or length(btrim(p_query)) < 8 or length(p_query)>2048 then
    return jsonb_build_object('found', false);
  end if;

  select c.student_id into v_sid
  from public.credentials c
  where c.is_active is true and c.code = p_query
  limit 1;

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
    and a.created_at >= (date_trunc('year', now() at time zone 'America/Lima') at time zone 'America/Lima');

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
$function$
;
notify pgrst,'reload schema';
commit;
