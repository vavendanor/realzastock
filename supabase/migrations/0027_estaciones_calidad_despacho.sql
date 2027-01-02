-- ============================================================
-- 0027: dos estaciones nuevas después de Producción
-- ============================================================
-- Control de calidad y Despacho. Va en un archivo aparte porque Postgres no deja
-- usar un valor nuevo de un enum en la misma transacción en que se agrega.
-- No modifica datos.
alter type public.estacion_produccion add value if not exists 'control_calidad';
alter type public.estacion_produccion add value if not exists 'despacho';
