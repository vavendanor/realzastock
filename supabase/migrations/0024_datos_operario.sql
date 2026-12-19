-- ============================================================
-- 0024: datos que ve el operario (dirección, región, plazo) y avisos de Corte
-- ============================================================
-- * El operario ahora ve la dirección y la región del pedido (no el nombre, RUT ni teléfono).
-- * Si el nombre del cliente aparece en la nota, se censura como [nombre].
-- * Corte ve, por cada mueble, los demás muebles de igual modelo y medida que todavía no pasan
--   por Corte (de otros días o sin planificar), con su número de pedido.
-- Solo cambia una función de lectura; no modifica datos.

-- Reemplaza en la nota las palabras del nombre del cliente por [nombre].
create or replace function public.censurar_nombre(p_texto text, p_cliente text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  t text := p_texto;
  palabra text;
begin
  if t is null or p_cliente is null then
    return t;
  end if;
  foreach palabra in array regexp_split_to_array(p_cliente, '[^[:alpha:]]+') loop
    if char_length(palabra) >= 3 then
      t := regexp_replace(t, '\y' || palabra || '\y', '[nombre]', 'gi');
    end if;
  end loop;
  return t;
end;
$$;
revoke execute on function public.censurar_nombre(text, text) from public, anon;
grant execute on function public.censurar_nombre(text, text) to authenticated;

drop function public.estacion_piezas();

create function public.estacion_piezas()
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
         k.direccion, o.region, o.fecha_pedido::date, o.plazo_desde::date,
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

revoke execute on function public.estacion_piezas() from public, anon;
grant execute on function public.estacion_piezas() to authenticated;
