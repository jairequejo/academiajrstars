-- Vincula únicamente combinaciones de sede, turno y grupo inequívocas.
-- No cambia pagos, asistencia ni fechas de registro.
begin;
update public.students s set horario=g.day_pattern, training_group_id=g.id
from public.training_groups g join public.sedes b on b.id=g.sede_id
where s.is_active and s.sede=b.nombre and b.nombre='La Molina'
 and s.horario='LMV' and s.turno='tarde' and s.grupo=g.code and g.day_pattern='LXS';
update public.students s set grupo=g.code, training_group_id=g.id
from public.training_groups g join public.sedes b on b.id=g.sede_id
where s.is_active and s.sede=b.nombre and b.nombre='Las Torrecitas'
 and s.horario='LMV' and s.turno='tarde' and g.code='Y1';
commit;
