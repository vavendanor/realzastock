/* Pantallas reales (Chrome) con un Supabase falso: no toca la base ni Shopify.
   1) VITE_SUPABASE_URL=https://falso.supabase.test VITE_SUPABASE_PUBLISHABLE_KEY=x npx vite --port 5199 --strictPort
   2) node pruebas/estaciones/pantallas.ui.mjs [carpeta-de-capturas] */
import puppeteer from 'puppeteer-core'
import { mkdirSync } from 'node:fs'
import { contador } from './banco.mjs'

const APP = 'https://localhost:5199'
const CAPTURAS = process.argv[2] ?? 'preview-tmp/capturas'
mkdirSync(CAPTURAS, { recursive: true })
const t = contador(), { chequeo } = t
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date())

const orden = (n, extra = {}) => ({
  id: `00000000-0000-0000-0000-00000000000${n}`, numero: `150${n}`, pedido_numero: `150${n}`, shopify_order_id: `gid://shopify/Order/${n}`, tipo: 'SOFÁ', modelo: 'OSORNO',
  orientacion: null, cm: '170 cm', color: 'GRIS PLATA', tela: 'LINO', region: 'Región Metropolitana', comuna: 'Las Condes', comuna_revisar: false, patas: 'PREDETERMINADAS',
  fecha_pedido: hoy, plazo_desde: null, titulo_shopify: null, es_adicional: false, etapa_b: false, etapa_i: false, etapa_a: false, etapa_c: false, listo: false, listo_en: null,
  estado: 'por_fabricar', cancelado_en: null, notas_produccion: 'Patas altas color nogal', origen: 'tienda_en_linea', origen_shopify: 'web', despachado_en: null,
  actualizado_en: new Date().toISOString(), pedido_creado_en: new Date().toISOString(), shopify_preparado: false, listo_origen: null, estacion: 'corte', planificado_para: hoy, ...extra,
})
const ORDENES = [orden(1), orden(2, { modelo: 'VALDIVIA', comuna: 'Ñuñoa', estacion: null, planificado_para: null }), orden(3, { estado: 'fabricado', listo: true, estacion: null })]
const pieza = (o, extra = {}) => ({ id: o.id, numero: o.numero, tipo: o.tipo, modelo: o.modelo, orientacion: null, cm: o.cm, color: o.color, tela: o.tela, patas: o.patas, comuna: o.comuna, notas: o.notas_produccion, planificado_para: hoy, atrasado: false, terminado: false, b: false, i: false, a: false, c: false, direccion: null, region: 'Región Metropolitana', fecha_pedido: hoy, plazo_desde: null, similares: null, ...extra })

const llamadas = []
function responder(peticion, rolCompleto) {
  const [rol, estacionDeCuenta = 'corte'] = rolCompleto.split(':')
  const url = new URL(peticion.url())
  const json = (cuerpo, extra = {}) => peticion.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', ...extra }, body: JSON.stringify(cuerpo) })
  if (peticion.method() === 'OPTIONS') return peticion.respond({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
  const tabla = url.pathname.replace('/rest/v1/', '')
  llamadas.push({ tabla, cuerpo: peticion.postData(), busqueda: url.search })
  if (url.pathname.startsWith('/auth/')) return json({ id: 'u', email: 'a@x.cl' })
  if (tabla === 'usuarios') {
    const fila = { rol, estacion: rol === 'operario' ? estacionDeCuenta : null }
    return json(peticion.headers().accept?.includes('object') ? fila : [{ id: 'u', nombre: 'Prueba', email: 'a@x.cl', creado_en: new Date().toISOString(), ...fila }])
  }
  if (tabla === 'rpc/estacion_piezas') return json([pieza(ORDENES[0], { b: true, atrasado: true, similares: [{ numero: '1520', dia: null }, { numero: '1533', dia: hoy }] }), pieza(ORDENES[1]), pieza(ORDENES[2], { terminado: true })])
  if (tabla === 'rpc/despacho_pedidos') return json([{ shopify_order_id: 'gid://shopify/Order/77', pedido_numero: '1577', cliente: 'Ana Pérez', telefono: '+56 9 1111 2222', direccion: 'Av. Siempre Viva 742', comuna: 'Providencia', region: 'Región Metropolitana', notas: null, muebles: [{ numero: '1577-1', tipo: 'SOFÁ', modelo: 'OSORNO', cm: '170 cm', orientacion: null, tela: 'LINO', patas: 'PREDETERMINADAS', estado: 'fabricado' }, { numero: '1577-2', tipo: 'POLTRONA', modelo: 'OSORNO', cm: null, orientacion: null, tela: 'LINO', patas: 'PREDETERMINADAS', estado: 'fabricado' }] }])
  if (tabla === 'rpc/crear_orden_manual') return json('00000000-0000-0000-0000-0000000000ff')
  if (tabla.startsWith('rpc/')) return json(null)
  if (tabla === 'ordenes_fabricacion') {
    if (peticion.method() === 'HEAD') return peticion.respond({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': '0-0/3' } })
    const id = url.searchParams.get('id')?.replace('eq.', '')
    if (id && peticion.headers().accept?.includes('object')) return json(ORDENES.find((o) => o.id === id))
    if (url.searchParams.get('neq') || url.searchParams.get('shopify_order_id')) return json([])
    return json(id ? [ORDENES.find((o) => o.id === id)] : ORDENES)
  }
  if (tabla === 'orden_estaciones') return json([])
  if (peticion.headers().accept?.includes('object')) return json(null)
  return json([])
}

const navegador = await puppeteer.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', acceptInsecureCerts: true, headless: true, args: ['--no-sandbox'] })
const errores = []
async function abrir(rol, ruta, ancho, alto) {
  const contexto = await navegador.createBrowserContext()
  const p = await contexto.newPage()
  await p.setViewport({ width: ancho, height: alto })
  await p.setBypassServiceWorker(true)
  p.on('pageerror', (e) => errores.push(`${ruta}: ${e.message}`))
  await p.setRequestInterception(true)
  p.on('request', (r) => (r.url().startsWith('https://falso.supabase.test') ? responder(r, rol) : r.continue()))
  await p.evaluateOnNewDocument(() => {
    const exp = Math.floor(Date.now() / 1000) + 3600
    localStorage.setItem('sb-falso-auth-token', JSON.stringify({ access_token: 'x', refresh_token: 'y', expires_at: exp, expires_in: 3600, token_type: 'bearer', user: { id: 'u', email: 'a@x.cl' } }))
  })
  await p.goto(APP + ruta, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await new Promise((r) => setTimeout(r, 5000))
  return p
}
const texto = (p) => p.evaluate(() => document.body.innerText)
const pulsar = async (p, nombre) => {
  const ok = await p.evaluate((n) => {
    const b = [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.innerText.trim()) === n && !b.disabled)
    b?.click()
    return Boolean(b)
  }, nombre)
  await new Promise((r) => setTimeout(r, 400))
  return ok
}
const sinDesborde = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

let p = await abrir('operario', '/estacion', 390, 844)
let s = await texto(p)
chequeo('operario: ve su estación, el mueble, la comuna y la nota', /Corte/.test(s) && /OSORNO/.test(s) && /Las Condes/.test(s) && /Patas altas/.test(s))
chequeo('operario: ve comuna, región, días del plazo y avisos de iguales', /Región Metropolitana/.test(s) && /Día \d+\/14/.test(s) && /Hay 2 más iguales/.test(s) && /1520/.test(s), s.slice(0, 400))
chequeo('operario de Corte ve la tela y no las patas', /\bTELA\b/.test(s) && !/\bPATAS\b/.test(s))
chequeo('operario en celular: sin desborde horizontal', await sinDesborde(p))
await p.screenshot({ path: `${CAPTURAS}/operario.png` })
chequeo('tocar A guarda la marca', (await pulsar(p, 'A del pedido 1501')) && llamadas.some((l) => l.tabla === 'rpc/estacion_marcar' && l.cuerpo.includes('"a"')))
await pulsar(p, 'Listo')
s = await texto(p)
chequeo('Listo con letras faltantes muestra la alerta', /Te falta marcar/.test(s), s.slice(0, 200))
await p.screenshot({ path: `${CAPTURAS}/operario-alerta.png` })
await pulsar(p, 'Sí, dar listo')
chequeo('al confirmar se envía el listo', llamadas.some((l) => l.tabla === 'rpc/estacion_listo' && l.cuerpo.includes('true')))
chequeo('Devolver pide confirmación y registra el motivo', (await pulsar(p, 'Devolver')) && (await p.$('textarea[aria-label="Motivo de la devolución"]')) !== null)
await p.type('textarea', 'Falta una pata')
await pulsar(p, 'Sí, devolver')
chequeo('Devolver llama a la función con el motivo', llamadas.some((l) => l.tabla === 'rpc/estacion_deshacer' && l.cuerpo.includes('Falta una pata')))

p = await abrir('administrador', '/pedidos', 1366, 900)
s = await texto(p)
chequeo('vista general: semana, plazo, estación y estados nuevos', /Semana/i.test(s) && /Faltan? \d+ día|Vence hoy/.test(s) && /Sin planificar/.test(s) && /Pendiente/.test(s), s.slice(0, 300))
chequeo('vista general: sin casillas de etapas', !/LISTO/.test(s))
chequeo('vista general: abre solo los por fabricar', llamadas.some((l) => l.tabla === 'ordenes_fabricacion' && /estado=eq\.por_fabricar/.test(l.busqueda)))
chequeo('vista general: el filtro de estado no queda marcado al entrar', (await p.$$eval('select', (xs) => xs.some((x) => x.value === 'todos'))))
const antes = llamadas.length
await p.click('button[data-dia]')
await new Promise((r) => setTimeout(r, 800))
chequeo('al elegir un día se ven todos los estados', llamadas.slice(antes).some((l) => l.tabla === 'ordenes_fabricacion' && !/estado=/.test(l.busqueda)))
chequeo('vista general: se puede buscar por N° de pedido y ver todos los entregados', /Buscar por N° de pedido/.test(s) && /Ver todos los entregados/.test(s))
chequeo('vista general: pide solo entregados de la semana', llamadas.some((l) => l.tabla === 'ordenes_fabricacion' && /despachado_en\.gte/.test(decodeURIComponent(l.busqueda))))
chequeo('vista general: sin notas ni "Manual" en la lista', !/Patas altas/.test(s) && (await p.$$eval('tbody tr', (f) => f.every((r) => !/Manual/.test(r.innerText)))))
chequeo('vista general: botón Entregado en el pedido fabricado', (await p.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Entregado'))))
await p.screenshot({ path: `${CAPTURAS}/vista-general.png` })
await p.click('input[aria-label="Elegir el mueble 1501"]')
await p.evaluate(() => document.querySelector('table')?.scrollIntoView({ block: 'end' }))
await p.screenshot({ path: `${CAPTURAS}/vista-general-lista.png` })
await p.click('input[aria-label="Elegir el mueble 1501"]')
await p.click('input[aria-label="Elegir el mueble 1502"]')
await pulsar(p, 'Planificar')
chequeo('planificar envía los muebles elegidos', llamadas.some((l) => l.tabla === 'rpc/planificar_muebles' && l.cuerpo.includes('000000000002')))

p = await abrir('operario:control_calidad', '/estacion', 390, 844)
s = await texto(p)
chequeo('calidad: casillas Probado, Embalado y Etiquetado (sin B I A C)', /Probado/.test(s) && /Embalado/.test(s) && /Etiquetado/.test(s) && !(await p.evaluate(() => [...document.querySelectorAll('button')].some((b) => /^[BIAC] del pedido/.test(b.getAttribute('aria-label') ?? '')))))
chequeo('calidad: título de la estación', /Control de calidad/.test(s))
await p.screenshot({ path: `${CAPTURAS}/calidad.png` })

p = await abrir('operario:despacho', '/estacion', 390, 844)
s = await texto(p)
chequeo('despacho: ve nombre, teléfono y dirección completa del cliente', /Ana Pérez/.test(s) && /\+56 9 1111 2222/.test(s) && /Av\. Siempre Viva 742/.test(s), s.slice(0, 300))
chequeo('despacho: lista los muebles del pedido y tiene el botón verde Entregado', /1577-1/.test(s) && /1577-2/.test(s) && (await p.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Entregado'))))
chequeo('despacho: sin desborde horizontal en celular', await sinDesborde(p))
await p.screenshot({ path: `${CAPTURAS}/despacho.png` })

p = await abrir('administrador', '/pedidos', 1366, 900)
chequeo('vista general: botón Nuevo pedido manual abre el formulario', (await pulsar(p, 'Nuevo pedido manual')) && /Parte en la estación/.test(await texto(p)) && /Motivo/.test(await texto(p)))
await p.type('input[placeholder="Ej: 1501"]:last-of-type', '1501').catch(() => undefined)
await p.evaluate(() => { const i = [...document.querySelectorAll('input')].find((x) => x.closest('label')?.innerText.includes('N° del pedido original')); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '1501'); i.dispatchEvent(new Event('input', { bubbles: true })) })
await p.evaluate(() => { const sel = [...document.querySelectorAll('select')].find((x) => x.closest('label')?.innerText.startsWith('Tipo')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, 'SOFÁ'); sel.dispatchEvent(new Event('change', { bubbles: true })) })
await p.evaluate(() => { const t = document.querySelector('textarea[aria-label="Motivo del pedido manual"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, 'Costura suelta'); t.dispatchEvent(new Event('input', { bubbles: true })) })
await p.screenshot({ path: `${CAPTURAS}/pedido-manual.png` })
await pulsar(p, 'Crear pedido')
chequeo('pedido manual: envía a crear_orden_manual con motivo y estación', llamadas.some((l) => l.tabla === 'rpc/crear_orden_manual' && l.cuerpo.includes('Costura suelta') && l.cuerpo.includes('"p_estacion":"corte"')))

p = await abrir('administrador', '/planificacion', 1366, 900)
s = await texto(p)
chequeo('planificación: una semana por estación con sus días y botón Añadir', /Semana de Corte/.test(s) && /Lunes/.test(s) && /Sábado/.test(s) && (await p.$$eval('[data-dia]', (x) => x.length)) === 6)
await p.screenshot({ path: `${CAPTURAS}/planificacion.png` })
chequeo('planificación: se cambia de estación', (await pulsar(p, 'Costura')) && /Semana de Costura/.test(await texto(p)))
chequeo('planificación: también están Control de calidad (y no Despacho)', (await pulsar(p, 'Control de calidad')) && /Semana de Control de calidad/.test(await texto(p)) && !(await p.evaluate(() => [...document.querySelectorAll('[role=tab]')].some((b) => b.innerText.trim() === 'Despacho'))))
await pulsar(p, 'Costura')
chequeo('planificación: Añadir abre la lista de muebles por fabricar', (await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Añadir a') && !b.disabled); b?.click(); return Boolean(b) })) && (await new Promise((r) => setTimeout(r, 600), 0) ?? true) && /Buscar por N° de pedido/.test(await texto(p)))
await p.screenshot({ path: `${CAPTURAS}/planificacion-anadir.png` })

p = await abrir('administrador', '/pedidos/00000000-0000-0000-0000-000000000003', 1366, 900)
chequeo('detalle: avance por estación y botón de entregado', /Avance en el taller/i.test(await texto(p)) && (await pulsar(p, 'Marcar pedido entregado')) && /entregado en Shopify/.test(await texto(p)))
await p.screenshot({ path: `${CAPTURAS}/detalle-entregado.png` })

p = await abrir('administrador', '/pedidos', 390, 844)
chequeo('vista general en celular: sin desborde horizontal', await sinDesborde(p))
await p.screenshot({ path: `${CAPTURAS}/vista-general-celular.png` })
chequeo('ninguna pantalla lanzó errores', errores.length === 0, errores.join(' | '))

await navegador.close()
t.fin()
