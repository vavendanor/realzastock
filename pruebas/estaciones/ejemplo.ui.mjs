/* Ejemplo paso a paso: un pedido ficticio pasa por las tres estaciones. Las pantallas son las reales y
   las reglas las de las migraciones (Postgres local); no toca la base real ni Shopify.
   1) VITE_SUPABASE_URL=https://falso.supabase.test VITE_SUPABASE_PUBLISHABLE_KEY=x npx vite --port 5199 --strictPort
   2) node pruebas/estaciones/ejemplo.ui.mjs <carpeta-de-capturas> */
import puppeteer from 'puppeteer-core'
import { mkdirSync } from 'node:fs'
import { banco, contador, U } from './banco.mjs'

const APP = 'https://localhost:5199'
const CAPTURAS = process.argv[2] ?? 'preview-tmp/ejemplo'
mkdirSync(CAPTURAS, { recursive: true })
const t = contador(), { chequeo } = t
const { q, como, orden, leer } = await banco()

const comun = { tela: 'LINO', color: 'GRIS PLATA', cm: '170 cm', region: 'Región Metropolitana', origen_shopify: 'web' }
const sofa = await orden({ ...comun, numero: '1501', pedido_numero: '1501', shopify_order_id: 'gid://shopify/Order/1501', comuna: 'Las Condes' })
await orden({ ...comun, numero: '1502', pedido_numero: '1502', shopify_order_id: 'gid://shopify/Order/1502', modelo: 'VALDIVIA', comuna: 'Ñuñoa' })
await q(`insert into ordenes_fabricacion_cliente (orden_id, cliente, inf_adicional) values ($1, 'Cliente de Ejemplo', 'Patas altas color nogal')`, [sofa])

const IDENT = /^[a-z_]+$/
async function seleccionar(quien, tabla, url) {
  const donde = [], args = []
  for (const [col, valor] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(col) || !IDENT.test(col)) continue
    const [op, ...resto] = valor.split('.')
    const v = resto.join('.')
    if (op === 'is') donde.push(`${col} is null`)
    else if (op === 'in') donde.push(`${col}::text in (${v.slice(1, -1).split(',').map((x) => `$${args.push(x.replace(/"/g, ''))}`).join(',')})`)
    else donde.push(`${col}::text ${{ eq: '=', neq: '<>', gte: '>=', lte: '<=' }[op]} $${args.push(v)}`)
  }
  const r = await como(quien, `select to_jsonb(f) fila from ${tabla} f ${donde.length ? 'where ' + donde.join(' and ') : ''}`, args)
  if (r.e) throw new Error(r.e)
  return r.r.map((x) => x.fila)
}

async function responder(peticion, quien) {
  const cabeceras = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range' }
  const json = (cuerpo, status = 200, extra = {}) => peticion.respond({ status, contentType: 'application/json', headers: { ...cabeceras, ...extra }, body: JSON.stringify(cuerpo) })
  if (peticion.method() === 'OPTIONS') return peticion.respond({ status: 204, headers: cabeceras })
  const url = new URL(peticion.url())
  const ruta = url.pathname.replace('/rest/v1/', '')
  const unoSolo = peticion.headers().accept?.includes('object')
  try {
    if (url.pathname.startsWith('/auth/')) return json({ id: quien, email: 'ejemplo@x.cl' })
    if (url.pathname.startsWith('/functions/v1/marcar-entregado')) {
      const r = await como('sync', `select marcar_entregado_pedido($1, $2)`, [JSON.parse(peticion.postData()).shopify_order_id, U.admin])
      return r.e ? json({ error: r.e }, 409) : json({ ok: true })
    }
    if (ruta.startsWith('rpc/')) {
      const nombre = ruta.slice(4)
      const cuerpo = JSON.parse(peticion.postData() || '{}')
      const claves = Object.keys(cuerpo)
      const sql = `select ${nombre === 'estacion_piezas' ? 'to_jsonb(f) fila from' : ''} ${nombre}(${claves.map((k, i) => `${k} => $${i + 1}`).join(',')}) ${nombre === 'estacion_piezas' ? 'f' : ''}`
      const r = await como(quien, sql, claves.map((k) => cuerpo[k]))
      if (r.e) return json({ message: r.e }, 400)
      return json(nombre === 'estacion_piezas' ? r.r.map((x) => x.fila) : null)
    }
    const filas = await seleccionar(quien, ruta, url)
    if (peticion.method() === 'HEAD') return peticion.respond({ status: 200, headers: { ...cabeceras, 'content-range': `0-0/${filas.length}` } })
    return json(unoSolo ? (filas[0] ?? null) : filas)
  } catch (err) {
    return json({ message: String(err.message) }, 400)
  }
}

const navegador = await puppeteer.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', acceptInsecureCerts: true })
const pausa = (ms = 900) => new Promise((r) => setTimeout(r, ms))
async function abrir(quien, ruta, ancho, alto) {
  const p = await (await navegador.createBrowserContext()).newPage()
  await p.setViewport({ width: ancho, height: alto })
  await p.setBypassServiceWorker(true)
  await p.setRequestInterception(true)
  p.on('request', (r) => (r.url().startsWith('https://falso.supabase.test') ? void responder(r, quien) : void r.continue()))
  await p.evaluateOnNewDocument((id) => {
    localStorage.setItem('sb-falso-auth-token', JSON.stringify({ access_token: 'x', refresh_token: 'y', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer', user: { id, email: 'ejemplo@x.cl' } }))
  }, quien)
  await p.goto(APP + ruta, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await pausa(5000)
  return p
}
const pulsar = async (p, nombre) => {
  await p.evaluate((n) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.innerText.trim()) === n && !b.disabled)?.click(), nombre)
  await pausa()
}
const foto = (p, nombre) => p.screenshot({ path: `${CAPTURAS}/${nombre}.png` })
const marcarTodo = async (p) => { for (const l of ['B', 'I', 'A', 'C']) await pulsar(p, `${l} del pedido 1501`) }

/* 1. El administrador planifica el sofá para hoy. */
let admin = await abrir(U.admin, '/pedidos', 1366, 900)
await admin.click('input[aria-label="Elegir el mueble 1501"]')
await pulsar(admin, 'Planificar')
await admin.evaluate(() => document.querySelector('table')?.scrollIntoView({ block: 'end' }))
await pausa()
await foto(admin, '1-admin-planifica')
chequeo('planificado en Corte', (await leer(sofa)).estacion === 'corte')

/* 2. Corte lo recibe; marca dos letras y pulsa Listo: aparece la alerta. */
const corte = await abrir(U.corte, '/estacion', 390, 844)
await pulsar(corte, 'B del pedido 1501')
await pulsar(corte, 'I del pedido 1501')
await pulsar(corte, 'Listo')
await foto(corte, '2-corte-alerta')
await pulsar(corte, 'Volver')
await pulsar(corte, 'A del pedido 1501')
await pulsar(corte, 'C del pedido 1501')
await pulsar(corte, 'Listo')
chequeo('pasa a Costura', (await leer(sofa)).estacion === 'costura')

/* 3. Costura lo recibe. */
const costura = await abrir(U.costura, '/estacion', 390, 844)
await foto(costura, '3-costura-recibe')
await marcarTodo(costura)
await pulsar(costura, 'Listo')

/* 4. Producción lo termina. */
const produccion = await abrir(U.produccion, '/estacion', 390, 844)
await marcarTodo(produccion)
await pulsar(produccion, 'Listo')
chequeo('queda fabricado', (await leer(sofa)).estado === 'fabricado')

/* 5 y 6. El administrador ve el avance y lo marca entregado. */
admin = await abrir(U.admin, `/pedidos/${sofa}`, 1366, 900)
await foto(admin, '4-admin-avance')
await pulsar(admin, 'Marcar pedido entregado')
await foto(admin, '5-admin-confirma-entrega')
await pulsar(admin, 'Sí, marcar entregado')
chequeo('queda entregado', (await leer(sofa)).estado === 'entregado')

await navegador.close()
t.fin()
