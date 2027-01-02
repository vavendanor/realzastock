-- ============================================================
-- 0028: flujo con Control de calidad y Despacho, plan por estación y pedidos manuales
-- ============================================================
-- Flujo: corte → costura → producción → control de calidad → despacho.
--  * Control de calidad usa las mismas columnas b, i, a de orden_estaciones:
--    b = Probado, i = Embalado, a = Etiquetado (c no se usa). Al darle "listo" el mueble pasa
--    a "fabricado".
--  * Despacho no marca casillas: ve los pedidos completos (todos sus muebles ya pasaron por
--    calidad), con los datos del cliente, y tiene el botón Entregado.
--  * Cada estación tiene su propio día para el mismo mueble (tabla orden_plan).
--    ordenes_fabricacion.planificado_para sigue siendo el día en la estación actual.
--  * Pedidos manuales (devoluciones que se arreglan y repasan estaciones): nunca escriben en Shopify.

-- ------------------------------------------------------------
-- 1) Plan por estación
-- ------------------------------------------------------------
create table public.orden_plan (
  orden_id uuid not null references public.ordenes_fabricacion(id) on delete cascade,
  estacion estacion_produccion not null,
  dia date not null,
  primary key (orden_id, estacion)
);
create index orden_plan_estacion_dia_idx on public.orden_plan (estacion, dia);

alter table public.orden_plan enable row level security;
create policy orden_plan_select on public.orden_plan
  for select to authenticated using (rol_actual() = 'administrador');
revoke all on public.orden_plan from public, anon, authenticated;
grant select on public.orden_plan to authenticated;

-- Lo que ya estaba planificado pasa a ser el plan de su estación actual.
insert into public.orden_plan (orden_id, estacion, dia)
select id, estacion, planificado_para from public.ordenes_fabricacion
where estacion is not null and planificado_para is not null and cancelado_en is null
on conflict do nothing;

-- Un pedido manual tiene su propio origen.
alter table public.ordenes_fabricacion drop constraint ordenes_fabricacion_origen_valido;
alter table public.ordenes_fabricacion
  add constraint ordenes_fabricacion_origen_valido check (origen in ('tienda_en_linea', 'manual_shopify', 'manual'));

-- ------------------------------------------------------------
-- 2) Orden de las estaciones y día de llegada
-- ------------------------------------------------------------
create or replace function public.estacion_siguiente(p estacion_produccion)
returns estacion_produccion
language sql
immutable
set search_path = public
as $$
  select case p
    when 'corte' then 'costura'::estacion_produccion
    when 'costura' then 'produccion'::estacion_produccion
    when 'produccion' then 'control_calidad'::estacion_produccion
    when 'control_calidad' then 'despacho'::estacion_produccion
  end;
$$;

-- Día en que el mueble aparece en una estación: el planificado si es futuro; si no, hoy.
create or replace function public._dia_llegada(p_orden_id uuid, p_estacion estacion_produccion)
returns date
language sql
stable
set search_path = public
as $$
  select greatest(coalesce((select dia from orden_plan where orden_id = p_orden_id and estacion = p_estacion), hoy_en_chile()), hoy_en_chile());
$$;

-- ------------------------------------------------------------
-- 3) Operario
-- ------------------------------------------------------------
create or replace function public.estacion_piezas()
returns table (
  id uuid, numero text, tipo text, modelo text, orientacion text, cm text, color text, tela text, patas text,
  comuna text, notas text, planificado_para date, atrasado boolean, terminado boolean,
  b boolean, i boolean, a boolean, c boolean,
  direccion text, region text, fecha_pedido date, plazo_desde date, similares jsonb
)
language sql
security definer
stable
set search_path = public
as $$
  select o.id, o.numero, o.tipo, o.modelo, o.orientacion, o.cm, o.color, o.tela, o.patas,
         o.comuna, censurar_nombre(o.notas_produccion, k.cliente), o.planificado_para,
         coalesce(o.planificado_para < hoy_en_chile(), false) and e.listo_en is null,
         e.listo_en is not null,
         coalesce(e.b, false), coalesce(e.i, false), coalesce(e.a, false), coalesce(e.c, false),
         null::text, o.region, o.fecha_pedido::date, o.plazo_desde::date,
         case when mi_estacion() = 'corte' and e.listo_en is null then (
           select coalesce(jsonb_agg(jsonb_build_object('numero', x.numero, 'dia', x.planificado_para) order by x.planificado_para nulls last, x.numero), '[]'::jsonb)
           from (
             select s.numero, s.planificado_para
             from ordenes_fabricacion s
             where s.id <> o.id
               and s.cancelado_en is null
               and s.estado = 'por_fabricar'
               and s.modelo is not distinct from o.modelo
               and s.cm is not distinct from o.cm
               and s.tipo is not distinct from o.tipo
               and (not s.es_adicional or s.tipo = 'COJÍN')
               and (s.estacion is null or s.estacion = 'corte')
               and not coalesce(s.estacion = 'corte' and s.planificado_para <= hoy_en_chile(), false)
               and not exists (select 1 from orden_estaciones z where z.orden_id = s.id and z.estacion = 'corte' and z.listo_en is not null)
             order by s.planificado_para nulls last, s.numero
             limit 40
           ) x
         ) end
  from ordenes_fabricacion o
  left join ordenes_fabricacion_cliente k on k.orden_id = o.id
  left join orden_estaciones e on e.orden_id = o.id and e.estacion = mi_estacion()
  left join orden_estaciones s on s.orden_id = o.id and s.estacion = estacion_siguiente(mi_estacion())
  where mi_estacion() is not null
    and mi_estacion() <> 'despacho'
    and o.cancelado_en is null
    and (
      (o.estacion = mi_estacion() and o.estado = 'por_fabricar' and o.planificado_para <= hoy_en_chile())
      or (
        (e.listo_en at time zone 'America/Santiago')::date = hoy_en_chile()
        and not coalesce(s.b or s.i or s.a or s.c, false) and s.listo_en is null
        and (o.estacion = estacion_siguiente(mi_estacion())
             or (mi_estacion() = 'control_calidad' and o.estado = 'fabricado' and o.listo_origen = 'app'))
      )
    )
  order by o.planificado_para, o.pedido_creado_en, o.numero;
$$;

create or replace function public.estacion_marcar(p_orden_id uuid, p_letra text, p_valor boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_letra is null or p_letra not in ('b', 'i', 'a', 'c') or p_valor is null
     or (mi_estacion() = 'control_calidad' and p_letra = 'c') or mi_estacion() = 'despacho' then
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
  v_sig estacion_produccion;
begin
  if v_estacion = 'despacho' then
    raise exception 'Despacho solo entrega pedidos.' using errcode = '42501';
  end if;
  perform _mueble_de_mi_estacion(p_orden_id);

  insert into orden_estaciones (orden_id, estacion) values (p_orden_id, v_estacion)
  on conflict (orden_id, estacion) do nothing;
  select * into v_fila from orden_estaciones where orden_id = p_orden_id and estacion = v_estacion;

  if v_estacion = 'control_calidad' then
    v_faltan := array_remove(array[
      case when not v_fila.b then 'Probado' end, case when not v_fila.i then 'Embalado' end,
      case when not v_fila.a then 'Etiquetado' end], null);
  else
    v_faltan := array_remove(array[
      case when not v_fila.b then 'B' end, case when not v_fila.i then 'I' end,
      case when not v_fila.a then 'A' end, case when not v_fila.c then 'C' end], null);
  end if;

  if cardinality(v_faltan) > 0 and not coalesce(p_confirmado, false) then
    raise exception 'Faltan: %', array_to_string(v_faltan, ', ') using errcode = 'P0001';
  end if;

  update orden_estaciones set listo_en = now(), listo_por = auth.uid(), faltantes = v_faltan
  where orden_id = p_orden_id and estacion = v_estacion;

  if v_estacion = 'control_calidad' then
    update ordenes_fabricacion
    set listo = true, listo_en = now(), listo_origen = 'app', estado = 'fabricado', actualizado_en = now()
    where id = p_orden_id;
  else
    v_sig := estacion_siguiente(v_estacion);
    update ordenes_fabricacion
    set estacion = v_sig, planificado_para = _dia_llegada(p_orden_id, v_sig), actualizado_en = now()
    where id = p_orden_id;
  end if;
end;
$$;

drop function public.estacion_deshacer(uuid, text);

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
  if v_estacion is null or v_estacion = 'despacho' then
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
  ) or (v_estacion <> 'control_calidad' and v_orden.estacion is distinct from estacion_siguiente(v_estacion))
    or (v_estacion = 'control_calidad' and (v_orden.estado <> 'fabricado' or v_orden.listo_origen is distinct from 'app')) then
    raise exception 'La etapa siguiente ya empezó: pide al administrador que lo devuelva.' using errcode = 'P0001';
  end if;

  update orden_estaciones set listo_en = null, listo_por = null, faltantes = '{}'
  where orden_id = p_orden_id and estacion = v_estacion;

  update ordenes_fabricacion
  set estacion = v_estacion, planificado_para = _dia_llegada(p_orden_id, v_estacion),
      estado = 'por_fabricar', listo = false, listo_en = null, listo_origen = null, actualizado_en = now()
  where id = p_orden_id;

  insert into orden_devoluciones (orden_id, estacion, usuario_id, motivo)
  values (p_orden_id, v_estacion, auth.uid(), v_motivo);
end;
$$;

-- ------------------------------------------------------------
-- 4) Administrador: plan por estación
-- ------------------------------------------------------------
-- Plan del día para la estación en que está el mueble (corte si aún no entra al taller).
-- p_fecha null: quitar del plan de esa estación.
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

  if p_fecha is null then
    delete from orden_plan p using ordenes_fabricacion o
    where o.id = any(v_ids) and p.orden_id = o.id and p.estacion = coalesce(o.estacion, 'corte');
  else
    insert into orden_plan (orden_id, estacion, dia)
    select id, coalesce(estacion, 'corte'), p_fecha from ordenes_fabricacion where id = any(v_ids)
    on conflict (orden_id, estacion) do update set dia = excluded.dia;
  end if;

  update ordenes_fabricacion
  set planificado_para = p_fecha,
      estacion = case when p_fecha is null then estacion else coalesce(estacion, 'corte') end,
      actualizado_en = now()
  where id = any(v_ids);
  return cardinality(v_ids);
end;
$$;

-- Plan del día de una estación concreta, sin mover el mueble. Sirve para dejar
-- planificadas las estaciones que vienen (corte lunes, costura martes, etc.).
create or replace function public.planificar_estacion(p_orden_ids uuid[], p_estacion estacion_produccion, p_fecha date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[] := _bloquear_muebles(p_orden_ids);
  v_malos text;
begin
  if p_estacion is null or p_estacion not in ('corte', 'costura', 'produccion', 'control_calidad') then
    raise exception 'Elige una estación del taller (corte, costura, producción o control de calidad).' using errcode = '22023';
  end if;
  if p_fecha < hoy_en_chile() then
    raise exception 'La fecha no puede ser anterior a hoy.' using errcode = '22023';
  end if;

  select string_agg(numero, ', ' order by numero) into v_malos
  from ordenes_fabricacion
  where id = any(v_ids)
    and (cancelado_en is not null or estado <> 'por_fabricar' or (es_adicional and tipo is distinct from 'COJÍN')
         or (estacion is not null and estacion > p_estacion));
  if v_malos is not null then
    raise exception 'No se pudo planificar: %. Son muebles que no están pendientes o que ya pasaron por esa estación. No se cambió ninguno.', v_malos
      using errcode = 'P0001';
  end if;

  if p_fecha is null then
    delete from orden_plan where orden_id = any(v_ids) and estacion = p_estacion;
  else
    insert into orden_plan (orden_id, estacion, dia)
    select unnest(v_ids), p_estacion, p_fecha
    on conflict (orden_id, estacion) do update set dia = excluded.dia;
  end if;

  -- Si el mueble está (o entra) en esa estación, también cambia su día visible.
  update ordenes_fabricacion
  set planificado_para = p_fecha,
      estacion = case when p_fecha is null then estacion else coalesce(estacion, 'corte') end,
      actualizado_en = now()
  where id = any(v_ids) and coalesce(estacion, 'corte') = p_estacion;
  return cardinality(v_ids);
end;
$$;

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
  if p_estacion is null or p_estacion = 'despacho' then
    raise exception 'Elige una estación del taller (corte, costura, producción o control de calidad).' using errcode = '22023';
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

  update ordenes_fabricacion o
  set estacion = p_estacion, estado = 'por_fabricar', listo = false, listo_en = null, listo_origen = null,
      planificado_para = _dia_llegada(o.id, p_estacion),
      ignorar_preparado = ignorar_preparado or shopify_preparado or coalesce(listo_origen = 'shopify', false),
      actualizado_en = now()
  where o.id = any(v_ids);
  return cardinality(v_ids);
end;
$$;

-- ------------------------------------------------------------
-- 5) Despacho
-- ------------------------------------------------------------
-- Un pedido llega a Despacho cuando TODOS sus muebles están fabricados y al menos uno pasó por
-- el control de calidad de la app. El retiro en tienda no pasa por Despacho.
create or replace function public.despacho_pedidos()
returns table (
  shopify_order_id text, pedido_numero text, cliente text, telefono text, direccion text,
  comuna text, region text, notas text, muebles jsonb
)
language sql
security definer
stable
set search_path = public
as $$
  with vivos as (
    select o.*, k.cliente as k_cliente, k.telefono as k_telefono, k.direccion as k_direccion,
           (z.orden_id is not null) as paso_calidad
    from ordenes_fabricacion o
    left join ordenes_fabricacion_cliente k on k.orden_id = o.id
    left join orden_estaciones z on z.orden_id = o.id and z.estacion = 'control_calidad' and z.listo_en is not null
    where o.cancelado_en is null and (not o.es_adicional or o.tipo = 'COJÍN')
  ), pedidos as (
    select v.shopify_order_id
    from vivos v
    group by v.shopify_order_id
    having bool_and(v.estado in ('fabricado', 'en_despacho', 'entregado'))
       and bool_or(v.estado in ('fabricado', 'en_despacho'))
       and bool_or(v.paso_calidad)
       and not bool_or(coalesce(v.comuna, '') ~* '^RETIRO')
  )
  select v.shopify_order_id, min(v.pedido_numero),
         (array_agg(v.k_cliente order by v.numero) filter (where v.k_cliente is not null))[1],
         (array_agg(v.k_telefono order by v.numero) filter (where v.k_telefono is not null))[1],
         (array_agg(v.k_direccion order by v.numero) filter (where v.k_direccion is not null))[1],
         min(v.comuna), min(v.region),
         (array_agg(censurar_nombre(v.notas_produccion, v.k_cliente) order by v.numero) filter (where v.notas_produccion is not null))[1],
         jsonb_agg(jsonb_build_object('numero', v.numero, 'tipo', v.tipo, 'modelo', v.modelo, 'cm', v.cm,
                   'orientacion', v.orientacion, 'tela', v.tela, 'patas', v.patas, 'estado', v.estado) order by v.numero)
  from vivos v
  join pedidos p on p.shopify_order_id = v.shopify_order_id
  where (mi_estacion() = 'despacho' or rol_actual() = 'administrador')
  group by v.shopify_order_id
  order by min(v.pedido_creado_en), min(v.pedido_numero);
$$;

-- ------------------------------------------------------------
-- 6) Pedidos manuales
-- ------------------------------------------------------------
-- p_origen: pedido existente que se copia (opcional). p_datos pisa lo copiado. Nunca toca Shopify.
create or replace function public.crear_orden_manual(
  p_origen uuid, p_datos jsonb, p_estacion estacion_produccion, p_dia date, p_motivo text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base ordenes_fabricacion;
  v_cli ordenes_fabricacion_cliente;
  v_datos jsonb := coalesce(p_datos, '{}'::jsonb);
  v_motivo text := nullif(btrim(p_motivo), '');
  v_orig text;
  v_numero text;
  v_id uuid := gen_random_uuid();
  v_n integer := 1;
  v_dia date;
begin
  if rol_actual() is distinct from 'administrador' then
    raise exception 'No tienes permiso para crear pedidos manuales.' using errcode = '42501';
  end if;
  if p_estacion is null or p_estacion not in ('corte', 'costura', 'produccion', 'control_calidad') then
    raise exception 'Elige la estación donde parte (corte, costura, producción o control de calidad).' using errcode = '22023';
  end if;
  if v_motivo is null or char_length(v_motivo) > 300 then
    raise exception 'Escribe el motivo (hasta 300 letras).' using errcode = '22023';
  end if;
  if p_dia < hoy_en_chile() then
    raise exception 'La fecha no puede ser anterior a hoy.' using errcode = '22023';
  end if;

  if p_origen is not null then
    select * into v_base from ordenes_fabricacion where id = p_origen;
    if not found then
      raise exception 'No se encontró el pedido que se quiere copiar.' using errcode = 'P0002';
    end if;
    select * into v_cli from ordenes_fabricacion_cliente where orden_id = p_origen;
  end if;

  v_orig := coalesce(v_base.numero, nullif(btrim(v_datos ->> 'numero_original'), ''));
  if v_orig is null or char_length(v_orig) > 40 then
    raise exception 'Escribe el número del pedido original.' using errcode = '22023';
  end if;
  v_orig := regexp_replace(v_orig, '-R[0-9]*$', '');
  v_numero := v_orig || '-R';
  while exists (select 1 from ordenes_fabricacion where numero = v_numero) loop
    v_n := v_n + 1;
    v_numero := v_orig || '-R' || v_n;
  end loop;

  if coalesce(nullif(btrim(v_datos ->> 'tipo'), ''), v_base.tipo) is null then
    raise exception 'Falta el tipo de mueble.' using errcode = '22023';
  end if;

  insert into ordenes_fabricacion (
    id, numero, pedido_numero, shopify_order_id, shopify_line_item_id, unidad, tipo, modelo, orientacion, cm, color, tela,
    region, comuna, patas, pedido_creado_en, fecha_pedido, plazo_desde, es_adicional, origen, origen_shopify,
    estacion, planificado_para)
  values (
    v_id, v_numero, coalesce(v_base.pedido_numero, v_orig), 'MANUAL-' || v_id, 'MANUAL-L-' || v_id, 1,
    coalesce(nullif(btrim(v_datos ->> 'tipo'), ''), v_base.tipo),
    coalesce(nullif(btrim(v_datos ->> 'modelo'), ''), v_base.modelo),
    coalesce(nullif(btrim(v_datos ->> 'orientacion'), ''), v_base.orientacion),
    coalesce(nullif(btrim(v_datos ->> 'cm'), ''), v_base.cm),
    coalesce(nullif(btrim(v_datos ->> 'color'), ''), v_base.color),
    coalesce(nullif(btrim(v_datos ->> 'tela'), ''), v_base.tela),
    coalesce(nullif(btrim(v_datos ->> 'region'), ''), v_base.region),
    coalesce(nullif(btrim(v_datos ->> 'comuna'), ''), v_base.comuna),
    coalesce(nullif(btrim(v_datos ->> 'patas'), ''), v_base.patas, 'PREDETERMINADAS'),
    now(), coalesce(v_base.fecha_pedido, hoy_en_chile()), hoy_en_chile(), false, 'manual', null,
    p_estacion, greatest(coalesce(p_dia, hoy_en_chile()), hoy_en_chile()))
  returning id into v_id;

  v_dia := greatest(coalesce(p_dia, hoy_en_chile()), hoy_en_chile());
  insert into orden_plan (orden_id, estacion, dia) values (v_id, p_estacion, v_dia);

  -- Datos del cliente (solo Despacho y administradores los ven) y nota para los operarios.
  insert into ordenes_fabricacion_cliente (orden_id, cliente, telefono, direccion, inf_adicional)
  values (v_id,
          coalesce(nullif(btrim(v_datos ->> 'cliente'), ''), v_cli.cliente),
          coalesce(nullif(btrim(v_datos ->> 'telefono'), ''), v_cli.telefono),
          coalesce(nullif(btrim(v_datos ->> 'direccion'), ''), v_cli.direccion),
          'Devolución: ' || v_motivo || coalesce(' · ' || nullif(v_cli.inf_adicional, ''), ''));

  insert into registro_cambios (usuario_id, tabla, accion, registro_id, antes, despues)
  values (auth.uid(), 'ordenes_fabricacion', 'manual', v_id, null,
          jsonb_build_object('numero', v_numero, 'estacion', p_estacion, 'copiado_de', p_origen));
  return v_id;
end;
$$;

-- ------------------------------------------------------------
-- 7) Permisos
-- ------------------------------------------------------------
revoke execute on function public.estacion_piezas(), public.estacion_marcar(uuid, text, boolean),
  public.estacion_listo(uuid, boolean), public.estacion_deshacer(uuid, text), public.planificar_muebles(uuid[], date),
  public.planificar_estacion(uuid[], estacion_produccion, date), public.mover_a_estacion(uuid[], estacion_produccion),
  public.despacho_pedidos(),
  public.crear_orden_manual(uuid, jsonb, estacion_produccion, date, text) from public, anon;
grant execute on function public.estacion_piezas(), public.estacion_marcar(uuid, text, boolean),
  public.estacion_listo(uuid, boolean), public.estacion_deshacer(uuid, text), public.planificar_muebles(uuid[], date),
  public.planificar_estacion(uuid[], estacion_produccion, date), public.mover_a_estacion(uuid[], estacion_produccion),
  public.despacho_pedidos(),
  public.crear_orden_manual(uuid, jsonb, estacion_produccion, date, text) to authenticated;
revoke execute on function public._dia_llegada(uuid, estacion_produccion) from public, anon, authenticated;
