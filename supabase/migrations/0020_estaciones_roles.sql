-- ============================================================
-- 0020: roles y estaciones, permisos mínimos y registro de cambios
-- ============================================================
-- Versión por estaciones. No borra tablas ni datos: a lo que sale de la app
-- (inventario, ventas, pedidos manuales, telas, hojas de fabricación y
-- despachos) solo se le quitan los permisos.
--
-- IMPORTANTE: aplicar junto con la publicación de la web nueva. La web antigua
-- no reconoce el rol "operario".
--
-- Cómo aplicarlo: Supabase -> SQL Editor -> New query -> Run.
-- ============================================================

-- 1) Roles y estaciones
alter type rol_usuario rename value 'bodega' to 'operario';

create type estacion_produccion as enum ('corte', 'costura', 'produccion');

alter table public.usuarios add column estacion estacion_produccion;
alter table public.usuarios add constraint usuarios_estacion_solo_operario
  check (estacion is null or rol = 'operario');

-- Quien deja de ser operario pierde la estación.
create or replace function public.limpiar_estacion()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.rol <> 'operario' then
    new.estacion := null;
  end if;
  return new;
end;
$$;

create trigger usuarios_limpiar_estacion
  before update of rol on public.usuarios
  for each row execute function public.limpiar_estacion();

-- Un usuario nuevo parte con lo mínimo: operario sin estación no accede a nada.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.usuarios (id, nombre, email, rol)
  values (new.id, coalesce(new.raw_user_meta_data->>'nombre', new.email), new.email, 'operario');
  return new;
end;
$$;

-- 2) Las tablas y funciones de producción quedan solo para el administrador.
--    Los operarios tendrán sus propias funciones, limitadas a su estación.
create or replace function public.tiene_acceso_produccion()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(rol_actual() = 'administrador', false);
$$;

-- 3) Lo que sale de la aplicación: sin permisos (los datos se conservan).
revoke all on public.productos, public.variantes, public.inventario, public.ventas, public.venta_items,
  public.pedidos, public.pedido_items, public.telas, public.hojas_fabricacion,
  public.hoja_fabricacion_pedidos, public.hoja_fabricacion_piezas
  from public, anon, authenticated;

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as firma
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('registrar_venta', 'crear_pedido', 'avanzar_estado_pedido', 'ajustar_tela',
        'crear_hoja_fabricacion', 'renombrar_hoja_fabricacion', 'agregar_pedidos_a_hoja',
        'quitar_pedido_de_hoja', 'eliminar_hoja_fabricacion', 'programar_despacho',
        'quitar_despacho_programado', 'marcar_despachado')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.firma);
  end loop;
end;
$$;

-- 4) Registro de cambios: quién cambió qué y cuándo. Sin datos de clientes.
create table public.registro_cambios (
  id bigint generated always as identity primary key,
  ocurrido_en timestamptz not null default now(),
  -- Null: lo hizo el sistema (sincronización con Shopify o función de servidor).
  usuario_id uuid,
  tabla text not null,
  accion text not null,
  registro_id uuid not null,
  antes jsonb,
  despues jsonb
);
create index registro_cambios_registro_idx on public.registro_cambios (registro_id, ocurrido_en desc);

alter table public.registro_cambios enable row level security;
create policy registro_cambios_select on public.registro_cambios
  for select to authenticated using (rol_actual() = 'administrador');
revoke all on public.registro_cambios from public, anon, authenticated, service_role;
grant select on public.registro_cambios to authenticated;

-- Los argumentos del disparador son las columnas que se vigilan.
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
    insert into registro_cambios (usuario_id, tabla, accion, registro_id, antes, despues)
    values (auth.uid(), tg_table_name, lower(tg_op),
            coalesce(v_nuevo ->> 'id', v_viejo ->> 'id')::uuid, v_antes, v_despues);
  end if;
  return null;
end;
$$;

create trigger ordenes_fabricacion_registro
  after update on public.ordenes_fabricacion
  for each row execute function public.registrar_cambio(
    'estado', 'etapa_b', 'etapa_i', 'etapa_a', 'etapa_c', 'listo', 'despacho_programado', 'plazo_desde', 'cancelado_en');

create trigger usuarios_registro
  after update or delete on public.usuarios
  for each row execute function public.registrar_cambio('rol', 'estacion');
