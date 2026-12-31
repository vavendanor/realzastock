-- ============================================================
-- 0026: solo los modelos reales de la tienda
-- ============================================================
-- Los modelos de Shopify son seis: VALENCIA, OSORNO, CHILLÁN, FRUTILLAR, VILLARRICA y MENDOZA.
-- Si un mueble llega con otro nombre en "modelo" (por ejemplo "FELPA AQUA", que es una tela),
-- ese texto pasa a la tela y el modelo queda vacío. Sirve para lo que ya está y para lo que
-- llegue con la sincronización. No toca adicionales (patas, cojines, envíos).

create or replace function public.normalizar_modelo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not new.es_adicional
     and new.tipo in ('SOFÁ', 'SOFÁ EN L', 'SOFÁ CAMA', 'POLTRONA')
     and new.modelo is not null
     and new.modelo not in ('VALENCIA', 'OSORNO', 'CHILLÁN', 'FRUTILLAR', 'VILLARRICA', 'MENDOZA') then
    new.tela := coalesce(new.tela, new.modelo);
    new.modelo := null;
  end if;
  return new;
end;
$$;

create trigger ordenes_fabricacion_modelo_real
  before insert or update of modelo, tipo on public.ordenes_fabricacion
  for each row execute function public.normalizar_modelo();

-- Corrige lo que ya está cargado (dispara el trigger sin cambiar nada más).
update public.ordenes_fabricacion set modelo = modelo where modelo is not null;
