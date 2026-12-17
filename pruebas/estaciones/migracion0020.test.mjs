/* Migración 0020 (roles, estaciones, permisos mínimos y registro de cambios) en Postgres local (PGlite).
   Correr desde la raíz:  node pruebas/estaciones/migracion0020.test.mjs */
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
let ok = 0, fallos = 0
const chequeo = (n, c, d = '') => { c ? (ok++, console.log('  OK   ', n)) : (fallos++, console.log('  FALLA', n, d)) }

const db = new PGlite()
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
  grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`)
const DIR = `${RAIZ}supabase/migrations`
const archivos = readdirSync(DIR).filter((f) => f.endsWith('.sql') && !f.startsWith('0011')).sort()
const aplicar = async (f) => {
  let sql = readFileSync(`${DIR}/${f}`, 'utf8')
  if (f.startsWith('0014')) sql = sql.split('-- PARTE 2: programación cada 5 minutos')[0]
  await db.exec(sql)
}
const q = async (sql, args) => (await db.query(sql, args)).rows
const ADMIN = '00000000-0000-0000-0000-00000000000a', OPER = '00000000-0000-0000-0000-00000000000b', NUEVO = '00000000-0000-0000-0000-00000000000d'

/* Usuarios que ya existían antes de la 0020. */
for (const f of archivos.filter((f) => f < '0020')) await aplicar(f)
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${ADMIN}', 'a@x.cl', '{}'), ('${OPER}', 'b@x.cl', '{}');
  update usuarios set rol = 'administrador' where id = '${ADMIN}'; update usuarios set rol = 'bodega' where id = '${OPER}';`)
for (const f of archivos.filter((f) => f >= '0020' && f < '0021')) await aplicar(f)
await db.exec(`insert into ordenes_fabricacion (numero, pedido_numero, shopify_order_id, shopify_line_item_id, pedido_creado_en)
  values ('T1', 'T1', 'o1', 'l1', now())`)
const orden = (await q(`select id from ordenes_fabricacion`))[0].id

async function intentar(quien, sql, args) {
  if (quien === 'anon') await db.exec(`select set_config('request.jwt.claims', '', false); set role anon`)
  else if (quien === 'sync') await db.exec(`select set_config('request.jwt.claims', '', false); set role service_role`)
  else await db.exec(`select set_config('request.jwt.claims', json_build_object('sub', '${quien}')::text, false); set role authenticated`)
  try { return { r: await q(sql, args) } } catch (e) { return { e: e.message } }
  finally { await db.exec(`reset role; select set_config('request.jwt.claims', '', false)`) }
}
const negado = (x) => /permission denied|No tienes permiso/.test(x.e ?? '')
const sinFilas = (x) => negado(x) || x.r?.length === 0

chequeo('el rol bodega pasa a llamarse operario', (await q(`select rol::text r from usuarios where id = '${OPER}'`))[0].r === 'operario')
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${NUEVO}', 'n@x.cl', '{}')`)
const nuevo = (await q(`select rol::text r, estacion from usuarios where id = '${NUEVO}'`))[0]
chequeo('un usuario nuevo queda como operario sin estación', nuevo.r === 'operario' && nuevo.estacion === null)

let x = await intentar(ADMIN, `update usuarios set estacion = 'corte' where id = '${OPER}' returning id`)
chequeo('el administrador asigna estación', x.r?.length === 1, x.e)
x = await intentar(OPER, `update usuarios set estacion = 'costura' where id = '${OPER}' returning id`)
chequeo('el operario no puede cambiar su estación', sinFilas(x))
x = await intentar(ADMIN, `update usuarios set estacion = 'corte' where id = '${ADMIN}'`)
chequeo('un administrador no tiene estación', /usuarios_estacion_solo_operario/.test(x.e ?? '') || (await q(`select estacion from usuarios where id = '${ADMIN}'`))[0].estacion === null)
await db.exec(`update usuarios set estacion = 'produccion' where id = '${NUEVO}'; update usuarios set rol = 'administrador' where id = '${NUEVO}'`)
chequeo('pasar a administrador limpia la estación', (await q(`select estacion from usuarios where id = '${NUEVO}'`))[0].estacion === null)

for (const t of ['ordenes_fabricacion', 'ordenes_fabricacion_cliente', 'registro_cambios', 'sync_shopify']) {
  chequeo(`el operario no lee ${t}`, sinFilas(await intentar(OPER, `select * from ${t}`)))
}
chequeo('el operario no puede marcar etapas con las funciones antiguas', negado(await intentar(OPER, `select marcar_etapa('${orden}', 'b', true)`)))
chequeo('el administrador sigue leyendo pedidos', (await intentar(ADMIN, `select * from ordenes_fabricacion`)).r?.length === 1)

for (const t of ['productos', 'variantes', 'inventario', 'ventas', 'venta_items', 'pedidos', 'pedido_items', 'telas', 'hojas_fabricacion', 'hoja_fabricacion_pedidos', 'hoja_fabricacion_piezas']) {
  chequeo(`lo retirado no se puede leer: ${t}`, negado(await intentar(ADMIN, `select * from ${t}`)))
}
const retiradas = (await q(`select p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
  ('registrar_venta','crear_pedido','avanzar_estado_pedido','ajustar_tela','crear_hoja_fabricacion','renombrar_hoja_fabricacion','agregar_pedidos_a_hoja','quitar_pedido_de_hoja','eliminar_hoja_fabricacion','programar_despacho','quitar_despacho_programado','marcar_despachado')
  and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`))
chequeo('las funciones retiradas no se pueden ejecutar', retiradas.length === 0, JSON.stringify(retiradas))

await db.exec(`delete from registro_cambios`)
x = await intentar(ADMIN, `select marcar_etapa('${orden}', 'b', true)`)
let reg = await q(`select usuario_id, antes, despues from registro_cambios where tabla = 'ordenes_fabricacion'`)
chequeo('queda registro de quién marcó y qué cambió', !x.e && reg.length === 1 && reg[0].usuario_id === ADMIN && reg[0].antes.etapa_b === false && reg[0].despues.etapa_b === true, x.e ?? JSON.stringify(reg))
x = await intentar('sync', `update ordenes_fabricacion set color = 'GRIS' where id = '${orden}' returning id`)
chequeo('la sincronización sigue escribiendo y no llena el registro', x.r?.length === 1 && (await q(`select count(*)::int n from registro_cambios`))[0].n === 1, x.e)
await db.exec(`update usuarios set estacion = 'costura' where id = '${OPER}'`)
chequeo('los cambios de rol y estación quedan registrados', (await q(`select count(*)::int n from registro_cambios where tabla = 'usuarios'`))[0].n === 1)
for (const quien of [ADMIN, OPER, 'sync', 'anon']) {
  chequeo(`nadie borra el registro (${quien === ADMIN ? 'administrador' : quien === OPER ? 'operario' : quien})`, negado(await intentar(quien, `delete from registro_cambios`)))
}

console.log(`\n${ok} comprobaciones OK, ${fallos} fallas`)
process.exit(fallos ? 1 : 0)
