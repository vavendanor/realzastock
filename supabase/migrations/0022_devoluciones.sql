-- ============================================================
-- 0022: devoluciones del operario (deshacer un "listo") con registro y motivo opcional
-- ============================================================
-- Cuando un operario deshace un "listo" queda anotado quién, cuándo y en qué
-- estación, con un motivo que puede ir en blanco. Solo el administrador lo lee.
-- No borra ni cambia datos existentes.
--
-- Cómo aplicarlo: Supabase -> SQL Editor -> New query -> Run.
-- ============================================================

create table public.orden_devoluciones (
  id bigint generated always as identity primary key,
  orden_id uuid not null references public.ordenes_fabricacion(id) on delete cascade,
  estacion estacion_produccion not null,
  usuario_id uuid references public.usuarios(id) on delete set null,
  motivo text check (motivo is null or char_length(motivo) <= 300),
  creado_en timestamptz not null default now()
);
create index orden_devoluciones_orden_idx on public.orden_devoluciones (orden_id, creado_en desc);

alter table public.orden_devoluciones enable row level security;
create policy orden_devoluciones_select on public.orden_devoluciones
  for select to authenticated using (rol_actual() = 'administrador');
revoke all on public.orden_devoluciones from public, anon, authenticated;
grant select on public.orden_devoluciones to authenticated;

-- La función cambia de firma (motivo opcional): se reemplaza la anterior.
drop function public.estacion_deshacer(uuid);

create function public.estacion_deshacer(p_orden_id uuid, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_estacion estacion_produccion := mi_estacion();
  v_orden ordenes_fabricacion;
  v_motivo text := nullif(btrim(p_motivo), '');
begin
  if v_estacion is null then
    raise exception 'No tienes una estación asignada.' using errcode = '42501';
  end if;
  if char_length(coalesce(v_motivo, '')) > 300 then
    raise exception 'El motivo puede tener hasta 300 letras.' using errcode = '22023';
  end if;
  select * into v_orden from ordenes_fabricacion where id = p_orden_id for update;

  if not found or v_orden.cancelado_en is not null or not exists (
    select 1 from orden_estaciones where orden_id = p_orden_id and estacion = v_estacion and listo_en is not null
  ) then
    raise exception 'No hay un "listo" de tu estación que deshacer.' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from orden_estaciones
    where orden_id = p_orden_id and estacion = estacion_siguiente(v_estacion) and (b or i or a or c or listo_en is not null)
  ) or (v_estacion <> 'produccion' and v_orden.estacion is distinct from estacion_siguiente(v_estacion))
    or (v_estacion = 'produccion' and (v_orden.estado <> 'fabricado' or v_orden.listo_origen is distinct from 'app')) then
    raise exception 'La etapa siguiente ya empezó: pide al administrador que lo devuelva.' using errcode = 'P0001';
  end if;

  update orden_estaciones set listo_en = null, listo_por = null, faltantes = '{}'
  where orden_id = p_orden_id and estacion = v_estacion;

  update ordenes_fabricacion
  set estacion = v_estacion, estado = 'por_fabricar', listo = false, listo_en = null, listo_origen = null, actualizado_en = now()
  where id = p_orden_id;

  insert into orden_devoluciones (orden_id, estacion, usuario_id, motivo)
  values (p_orden_id, v_estacion, auth.uid(), v_motivo);
end;
$$;

revoke execute on function public.estacion_deshacer(uuid, text) from public, anon;
grant execute on function public.estacion_deshacer(uuid, text) to authenticated;
