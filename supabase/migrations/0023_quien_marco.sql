-- ============================================================
-- 0023: quién marcó cada letra (B, I, A, C) de cada estación
-- ============================================================
-- Guarda el usuario que marcó cada letra. "Quién dio listo" ya existía (listo_por).
-- Solo agrega columnas y un trigger; no cambia ni borra datos.

alter table public.orden_estaciones
  add column b_por uuid references public.usuarios(id) on delete set null,
  add column i_por uuid references public.usuarios(id) on delete set null,
  add column a_por uuid references public.usuarios(id) on delete set null,
  add column c_por uuid references public.usuarios(id) on delete set null;

create or replace function public.anotar_quien_marco()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.b is distinct from old.b then new.b_por := case when new.b then auth.uid() end; end if;
  if tg_op = 'INSERT' or new.i is distinct from old.i then new.i_por := case when new.i then auth.uid() end; end if;
  if tg_op = 'INSERT' or new.a is distinct from old.a then new.a_por := case when new.a then auth.uid() end; end if;
  if tg_op = 'INSERT' or new.c is distinct from old.c then new.c_por := case when new.c then auth.uid() end; end if;
  return new;
end;
$$;

create trigger orden_estaciones_quien_marco
  before insert or update on public.orden_estaciones
  for each row execute function public.anotar_quien_marco();
