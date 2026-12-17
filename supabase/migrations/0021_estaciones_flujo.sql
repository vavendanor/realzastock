-- ============================================================
-- 0021: estaciones (Corte, Costura, Producción), planificación y entrega
-- ============================================================
-- El operario no lee ni escribe tablas: solo usa las funciones estacion_*,
-- limitadas a su estación. Se aplica junto con la 0020 y la web nueva.
-- ============================================================

alter table public.ordenes_fabricacion
  add column estacion estacion_produccion,
  add column planificado_para date,
  -- El administrador lo devolvió al taller aunque Shopify lo tenía preparado: la
  -- sincronización no lo vuelve a dar por fabricado.
  add column ignorar_preparado boolean not null default false;

create index ordenes_fabricacion_estacion_idx on public.ordenes_fabricacion (estacion, planificado_para)
  where estacion is not null;

-- Las cuatro letras de cada estación, por mueble.
create table public.orden_estaciones (
  orden_id uuid not null references public.ordenes_fabricacion(id) on delete cascade,
  estacion estacion_produccion not null,
  b boolean not null default false,
  i boolean not null default false,
  a boolean not null default false,
  c boolean not null default false,
  listo_en timestamptz,
  listo_por uuid references public.usuarios(id) on delete set null,
  -- Letras sin marcar cuando se dio "listo" igual.
  faltantes text[] not null default '{}',
  primary key (orden_id, estacion)
);

alter table public.orden_estaciones enable row level security;
create policy orden_estaciones_select on public.orden_estaciones
  for select to authenticated using (rol_actual() = 'administrador');
revoke all on public.orden_estaciones from public, anon, authenticated;
grant select on public.orden_estaciones to authenticated;

-- El registro también cubre las estaciones (su clave es orden_id).
create or replace function public.registrar_cambio()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_antes jsonb := '{}';
  v_despues jsonb := '{}';
  v_viejo jsonb := case when tg_op = 'INSERT' then '{}' else to_jsonb(old) end;
  v_nuevo jsonb := case when tg_op = 'DELETE' then '{}' else to_jsonb(new) end;
  v_col text;
begin
  foreach v_col in array tg_argv loop
    if (v_viejo -> v_col) is distinct from (v_nuevo -> v_col) then
      v_antes := v_antes || jsonb_build_object(v_col, v_viejo -> v_col);
      v_despues := v_despues || jsonb_build_object(v_col, v_nuevo -> v_col);
    end if;
  end loop;

  if v_despues <> '{}' then
    if tg_table_name = 'orden_estaciones' then
      v_despues := v_despues || jsonb_build_object('estacion', coalesce(v_nuevo -> 'estacion', v_viejo -> 'estacion'));
    end if;
    insert into registro_cambios (usuario_id, tabla, accion, registro_id, antes, despues)
    values (auth.uid(), tg_table_name, lower(tg_op),
            coalesce(v_nuevo ->> 'id', v_viejo ->> 'id', v_nuevo ->> 'orden_id', v_viejo ->> 'orden_id')::uuid,
            v_antes, v_despues);
  end if;
  return null;
end;
$$;

create trigger orden_estaciones_registro
  after insert or update or delete on public.orden_estaciones
  for each row execute function public.registrar_cambio('b', 'i', 'a', 'c', 'listo_en', 'faltantes');

drop trigger ordenes_fabricacion_registro on public.ordenes_fabricacion;
create trigger ordenes_fabricacion_registro
  after update on public.ordenes_fabricacion
  for each row execute function public.registrar_cambio(
    'estado', 'etapa_b', 'etapa_i', 'etapa_a', 'etapa_c', 'listo', 'despacho_programado', 'plazo_desde', 'cancelado_en',
    'estacion', 'planificado_para');

-- Lo que deja de estar pendiente (terminado, preparado en Shopify o cancelado) sale de las estaciones.
create or replace function public.salir_de_estaciones()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.estado <> 'por_fabricar' or new.cancelado_en is not null then
    new.estacion := null;
  end if;
  -- Si Shopify deja de tenerlo preparado, el próximo "preparado" vuelve a valer.
  if old.shopify_preparado and not new.shopify_preparado then
    new.ignorar_preparado := false;
  end if;
  return new;
end;
$$;

create trigger ordenes_fabricacion_salir_de_estaciones
  before update on public.ordenes_fabricacion
  for each row execute function public.salir_de_estaciones();

create or replace function public.mi_estacion()
returns estacion_produccion
language sql
security definer
stable
set search_path = public
as $$
  select estacion from usuarios where id = auth.uid() and rol = 'operario';
$$;

create or replace function public.hoy_en_chile()
returns date
language sql
stable
set search_path = public
as $$
  select (now() at time zone 'America/Santiago')::date;
$$;

create or replace function public.estacion_siguiente(p estacion_produccion)
returns estacion_produccion
language sql
immutable
set search_path = public
as $$
  select case p when 'corte' then 'costura'::estacion_produccion when 'costura' then 'produccion'::estacion_produccion end;
$$;

-- ------------------------------------------------------------
-- Operario
-- ------------------------------------------------------------
-- Lo pendiente de su estación hasta hoy y lo que terminó hoy y todavía puede deshacer.
create or replace function public.estacion_piezas()
returns table (
  id uuid, numero text, tipo text, modelo text, orientacion text, cm text, color text, tela text, patas text,
  comuna text, notas text, planificado_para date, atrasado boolean, terminado boolean,
  b boolean, i boolean, a boolean, c boolean
)
language sql
security definer
stable
set search_path = public
as $$
  select o.id, o.numero, o.tipo, o.modelo, o.orientacion, o.cm, o.color, o.tela, o.patas,
         o.comuna, o.notas_produccion, o.planificado_para,
         coalesce(o.planificado_para < hoy_en_chile(), false) and e.listo_en is null,
         e.listo_en is not null,
         coalesce(e.b, false), coalesce(e.i, false), coalesce(e.a, false), coalesce(e.c, false)
  from ordenes_fabricacion o
  left join orden_estaciones e on e.orden_id = o.id and e.estacion = mi_estacion()
  left join orden_estaciones s on s.orden_id = o.id and s.estacion = estacion_siguiente(mi_estacion())
  where mi_estacion() is not null
    and o.cancelado_en is null
    and (
      (o.estacion = mi_estacion() and o.estado = 'por_fabricar' and o.planificado_para <= hoy_en_chile())
      or (
        (e.listo_en at time zone 'America/Santiago')::date = hoy_en_chile()
        and not coalesce(s.b or s.i or s.a or s.c, false) and s.listo_en is null
        and (o.estacion = estacion_siguiente(mi_estacion())
             or (mi_estacion() = 'produccion' and o.estado = 'fabricado' and o.listo_origen = 'app'))
      )
    )
  order by o.planificado_para, o.pedido_creado_en, o.numero;
$$;

-- Bloquea el mueble y comprueba que está pendiente en la estación de quien llama.
create or replace function public._mueble_de_mi_estacion(p_orden_id uuid)
returns ordenes_fabricacion
language plpgsql
security definer
set search_path = public
as $$
declare
  v_orden ordenes_fabricacion;
begin
  if mi_estacion() is null then
    raise exception 'No tienes una estación asignada.' using errcode = '42501';
  end if;
  select * into v_orden from ordenes_fabricacion where id = p_orden_id for update;
  if not found or v_orden.cancelado_en is not null or v_orden.estado <> 'por_fabricar'
     or v_orden.estacion is distinct from mi_estacion()
     or v_orden.planificado_para is null or v_orden.planificado_para > hoy_en_chile() then
    raise exception 'Este mueble ya no está en tu estación. Actualiza la lista.' using errcode = 'P0001';
  end if;
  return v_orden;
end;
$$;

create or replace function public.estacion_marcar(p_orden_id uuid, p_letra text, p_valor boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_letra is null or p_letra not in ('b', 'i', 'a', 'c') or p_valor is null then
    raise exception 'Marca inválida.' using errcode = '22023';
  end if;
  perform _mueble_de_mi_estacion(p_orden_id);

  insert into orden_estaciones (orden_id, estacion) values (p_orden_id, mi_estacion())
  on conflict (orden_id, estacion) do nothing;

  update orden_estaciones
  set b = case when p_letra = 'b' then p_valor else b end,
      i = case when p_letra = 'i' then p_valor else i end,
      a = case when p_letra = 'a' then p_valor else a end,
      c = case when p_letra = 'c' then p_valor else c end
  where orden_id = p_orden_id and estacion = mi_estacion();
end;
$$;

create or replace function public.estacion_listo(p_orden_id uuid, p_confirmado boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_estacion estacion_produccion := mi_estacion();
  v_fila orden_estaciones;
  v_faltan text[];
begin
  perform _mueble_de_mi_estacion(p_orden_id);

  insert into orden_estaciones (orden_id, estacion) values (p_orden_id, v_estacion)
  on conflict (orden_id, estacion) do nothing;
  select * into v_fila from orden_estaciones where orden_id = p_orden_id and estacion = v_estacion;

  v_faltan := array_remove(array[
    case when not v_fila.b then 'B' end, case when not v_fila.i then 'I' end,
    case when not v_fila.a then 'A' end, case when not v_fila.c then 'C' end], null);

  if cardinality(v_faltan) > 0 and not coalesce(p_confirmado, false) then
    raise exception 'Faltan: %', array_to_string(v_faltan, ', ') using errcode = 'P0001';
  end if;

  update orden_estaciones set listo_en = now(), listo_por = auth.uid(), faltantes = v_faltan
  where orden_id = p_orden_id and estacion = v_estacion;

  if v_estacion = 'produccion' then
    update ordenes_fabricacion
    set listo = true, listo_en = now(), listo_origen = 'app', estado = 'fabricado', actualizado_en = now()
    where id = p_orden_id;
  else
    update ordenes_fabricacion set estacion = estacion_siguiente(v_estacion), actualizado_en = now()
    where id = p_orden_id;
  end if;
end;
$$;

create or replace function public.estacion_deshacer(p_orden_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_estacion estacion_produccion := mi_estacion();
  v_orden ordenes_fabricacion;
begin
  if v_estacion is null then
    raise exception 'No tienes una estación asignada.' using errcode = '42501';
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
end;
$$;

-- ------------------------------------------------------------
-- Administrador
-- ------------------------------------------------------------
create or replace function public._bloquear_muebles(p_orden_ids uuid[])
returns uuid[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
  v_existen integer;
begin
  if rol_actual() is distinct from 'administrador' then
    raise exception 'No tienes permiso para planificar.' using errcode = '42501';
  end if;
  select array_agg(distinct x) into v_ids from unnest(p_orden_ids) as x where x is not null;
  if v_ids is null or cardinality(v_ids) > 500 then
    raise exception 'Elige entre 1 y 500 muebles.' using errcode = '22023';
  end if;
  perform 1 from ordenes_fabricacion where id = any(v_ids) order by id for update;
  select count(*) into v_existen from ordenes_fabricacion where id = any(v_ids);
  if v_existen <> cardinality(v_ids) then
    raise exception 'Alguno de los muebles indicados no existe.' using errcode = '23503';
  end if;
  return v_ids;
end;
$$;

-- p_fecha null: quitar del plan (conserva en qué estación iba).
create or replace function public.planificar_muebles(p_orden_ids uuid[], p_fecha date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[] := _bloquear_muebles(p_orden_ids);
  v_malos text;
begin
  if p_fecha < hoy_en_chile() then
    raise exception 'La fecha no puede ser anterior a hoy.' using errcode = '22023';
  end if;

  select string_agg(numero, ', ' order by numero) into v_malos
  from ordenes_fabricacion
  where id = any(v_ids)
    and (cancelado_en is not null or estado <> 'por_fabricar' or (es_adicional and tipo is distinct from 'COJÍN'));
  if v_malos is not null then
    raise exception 'Solo los muebles y cojines pendientes pasan por las estaciones. No se pudo con: %. No se cambió ninguno.', v_malos
      using errcode = 'P0001';
  end if;

  update ordenes_fabricacion
  set planificado_para = p_fecha,
      estacion = case when p_fecha is null then estacion else coalesce(estacion, 'corte') end,
      actualizado_en = now()
  where id = any(v_ids);
  return cardinality(v_ids);
end;
$$;

-- Para partir con lo que ya estaba empezado y para devolver un mueble con fallas.
create or replace function public.mover_a_estacion(p_orden_ids uuid[], p_estacion estacion_produccion)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[] := _bloquear_muebles(p_orden_ids);
  v_malos text;
begin
  if p_estacion is null then
    raise exception 'Elige la estación.' using errcode = '22023';
  end if;
  select string_agg(numero, ', ' order by numero) into v_malos
  from ordenes_fabricacion
  where id = any(v_ids)
    and (cancelado_en is not null or estado = 'entregado' or (es_adicional and tipo is distinct from 'COJÍN'));
  if v_malos is not null then
    raise exception 'No se pueden mover: %. No se cambió ninguno.', v_malos using errcode = 'P0001';
  end if;

  -- El enum está en el orden del taller: se borra esa estación y las siguientes.
  delete from orden_estaciones where orden_id = any(v_ids) and estacion >= p_estacion;

  update ordenes_fabricacion
  set estacion = p_estacion, estado = 'por_fabricar', listo = false, listo_en = null, listo_origen = null,
      planificado_para = coalesce(planificado_para, hoy_en_chile()),
      ignorar_preparado = ignorar_preparado or shopify_preparado or coalesce(listo_origen = 'shopify', false),
      actualizado_en = now()
  where id = any(v_ids);
  return cardinality(v_ids);
end;
$$;

-- La sincronización no sube lo que se devolvió al taller.
create or replace function public.marcar_fabricadas_shopify(p_ids uuid[], p_cuando timestamptz default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_subidas integer;
begin
  update ordenes_fabricacion
  set listo = true, listo_en = coalesce(p_cuando, now()), listo_origen = 'shopify', estado = 'fabricado', actualizado_en = now()
  where id = any(p_ids) and estado = 'por_fabricar' and not listo and cancelado_en is null and not ignorar_preparado;

  get diagnostics v_subidas = row_count;
  return v_subidas;
end;
$$;

-- ------------------------------------------------------------
-- Entregado: solo la función de servidor, después de actualizar Shopify.
-- ------------------------------------------------------------
create or replace function public.marcar_entregado_pedido(p_shopify_order_id text, p_usuario uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_filas integer;
begin
  perform 1 from ordenes_fabricacion where shopify_order_id = p_shopify_order_id order by id for update;

  if exists (
    select 1 from ordenes_fabricacion
    where shopify_order_id = p_shopify_order_id and cancelado_en is null and estado = 'por_fabricar'
      and (not es_adicional or tipo = 'COJÍN')
  ) then
    raise exception 'El pedido tiene muebles sin fabricar.' using errcode = 'P0001';
  end if;

  with cambiadas as (
    update ordenes_fabricacion
    set estado = 'entregado', actualizado_en = now()
    where shopify_order_id = p_shopify_order_id and cancelado_en is null and estado in ('fabricado', 'en_despacho')
    returning id
  ), anotadas as (
    insert into registro_cambios (usuario_id, tabla, accion, registro_id, antes, despues)
    select p_usuario, 'ordenes_fabricacion', 'entrega', id, null, jsonb_build_object('estado', 'entregado') from cambiadas
    returning 1
  )
  select count(*) into v_filas from anotadas;
  return v_filas;
end;
$$;

-- ------------------------------------------------------------
-- Permisos
-- ------------------------------------------------------------
revoke execute on function public.marcar_etapa(uuid, text, boolean), public.guardar_cambios_etapas(jsonb),
  public.avanzar_estado_orden(uuid) from public, anon, authenticated;

revoke execute on function public.mi_estacion(), public.estacion_piezas(), public.estacion_marcar(uuid, text, boolean),
  public.estacion_listo(uuid, boolean), public.estacion_deshacer(uuid), public.planificar_muebles(uuid[], date),
  public.mover_a_estacion(uuid[], estacion_produccion) from public, anon;
grant execute on function public.mi_estacion(), public.estacion_piezas(), public.estacion_marcar(uuid, text, boolean),
  public.estacion_listo(uuid, boolean), public.estacion_deshacer(uuid), public.planificar_muebles(uuid[], date),
  public.mover_a_estacion(uuid[], estacion_produccion) to authenticated;

revoke execute on function public._mueble_de_mi_estacion(uuid), public._bloquear_muebles(uuid[]),
  public.marcar_entregado_pedido(text, uuid) from public, anon, authenticated;
grant execute on function public.marcar_entregado_pedido(text, uuid) to service_role;
