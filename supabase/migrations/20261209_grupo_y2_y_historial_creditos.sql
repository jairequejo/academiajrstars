begin;

-- 1) Grupo Y2 en Yecilu (Las Torrecitas), hora consecutiva a Y1 (17:00-18:00 -> 18:00-19:00)
insert into public.training_groups (sede_id, code, day_pattern, turno, starts_at, ends_at, label, saturday_note, is_active)
select s.id, 'Y2', 'LMV', 'tarde', '18:00'::time, '19:00'::time, 'Lunes, miércoles y viernes · 6 a 7 p. m.', null, true
from public.sedes s
where s.nombre = 'Las Torrecitas'
on conflict (sede_id, code) do update
set day_pattern = excluded.day_pattern,
    turno = excluded.turno,
    starts_at = excluded.starts_at,
    ends_at = excluded.ends_at,
    label = excluded.label,
    is_active = true;

-- 2) Historial detallado de créditos de batidos (recargas, canjes y ajustes con concepto y fecha)
create table if not exists public.credit_movements (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  delta integer not null check (delta <> 0),
  movement_type text not null check (movement_type in ('recarga', 'canje', 'ajuste')),
  concept text not null,
  balance_after integer,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create index if not exists idx_credit_movements_student_created
  on public.credit_movements (student_id, created_at desc);

alter table public.credit_movements enable row level security;
revoke all on public.credit_movements from public, anon, authenticated;
grant select, insert on public.credit_movements to authenticated;

drop policy if exists credit_movements_admin on public.credit_movements;
create policy credit_movements_admin
  on public.credit_movements
  for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

commit;
