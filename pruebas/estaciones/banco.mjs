/* Postgres local (PGlite) con las migraciones reales, usuarios de cada rol y utilidades. */
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
export const U = {
  admin: '00000000-0000-0000-0000-00000000000a',
  corte: '00000000-0000-0000-0000-0000000000c1',
  costura: '00000000-0000-0000-0000-0000000000c2',
  produccion: '00000000-0000-0000-0000-0000000000c3',
  sinEstacion: '00000000-0000-0000-0000-0000000000c4',
  calidad: '00000000-0000-0000-0000-0000000000c5',
  despacho: '00000000-0000-0000-0000-0000000000c6',
}

export function contador() {
  const r = { ok: 0, fallas: 0 }
  r.chequeo = (n, c, d = '') => { c ? (r.ok++, console.log('  OK   ', n)) : (r.fallas++, console.log('  FALLA', n, d)) }
  r.fin = () => { console.log(`\n${r.ok} comprobaciones OK, ${r.fallas} fallas`); process.exit(r.fallas ? 1 : 0) }
  return r
}

export async function banco() {
  const db = new PGlite()
  await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$
      select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
    grant usage on schema auth to anon, authenticated; grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`)
  const dir = `${RAIZ}supabase/migrations`
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql') && !f.startsWith('0011')).sort()) {
    let sql = readFileSync(`${dir}/${f}`, 'utf8')
    if (f.startsWith('0014')) sql = sql.split('-- PARTE 2: programación cada 5 minutos')[0]
    await db.exec(sql)
  }
  for (const [nombre, id] of Object.entries(U)) await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${id}', '${nombre}@x.cl', '{}')`)
  await db.exec(`update usuarios set rol = 'administrador' where id = '${U.admin}';
    update usuarios set estacion = 'corte' where id = '${U.corte}';
    update usuarios set estacion = 'costura' where id = '${U.costura}';
    update usuarios set estacion = 'produccion' where id = '${U.produccion}';
    update usuarios set estacion = 'control_calidad' where id = '${U.calidad}';
    update usuarios set estacion = 'despacho' where id = '${U.despacho}';`)

  const q = async (sql, args) => (await db.query(sql, args)).rows
  /* Ejecuta como un usuario de la app, como "sync" (service_role) o como "anon". */
  async function como(quien, sql, args) {
    const rol = quien === 'anon' ? 'anon' : quien === 'sync' ? 'service_role' : 'authenticated'
    const claims = rol === 'authenticated' ? JSON.stringify({ sub: quien }) : ''
    await db.exec(`select set_config('request.jwt.claims', '${claims}', false); set role ${rol}`)
    try { return { r: await q(sql, args) } } catch (e) { return { e: e.message } }
    finally { await db.exec(`reset role; select set_config('request.jwt.claims', '', false)`) }
  }
  let n = 0
  async function orden(extra = {}) {
    n++
    const fila = { numero: `T${n}`, pedido_numero: `T${n}`, shopify_order_id: `o${n}`, shopify_line_item_id: `l${n}`, tipo: 'SOFÁ', modelo: 'OSORNO', pedido_creado_en: new Date().toISOString(), ...extra }
    const cols = Object.keys(fila)
    return (await q(`insert into ordenes_fabricacion (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning id`, Object.values(fila)))[0].id
  }
  const leer = async (id) => (await q(`select * from ordenes_fabricacion where id = $1`, [id]))[0]
  return { db, q, como, orden, leer }
}
