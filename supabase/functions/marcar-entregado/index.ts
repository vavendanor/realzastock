// ============================================================
// Edge Function: marcar-entregado
// ============================================================
// Es el único lugar desde donde la app MODIFICA Shopify. Marca como entregado un
// pedido completo y solo después lo cambia en la app.
//
// Reglas:
//   - Solo un administrador, o un operario de la estación Despacho, con sesión.
//   - Todos los muebles del pedido deben estar fabricados.
//   - El pedido debe estar preparado en Shopify (la app no lo prepara).
//   - El retiro en tienda no se marca desde la app.
//   - Si Shopify rechaza el cambio, en la app no cambia nada.
//   - Un pedido manual (id "MANUAL-...", una devolución que se arregló) nunca se toca en Shopify:
//     solo se marca en la app.
//
// Secretos: SHOPIFY_SHOP y SHOPIFY_ENTREGA_TOKEN (token de la Admin API con
// read_orders y write_fulfillments). Se usa un token aparte del de la
// sincronización, que sigue siendo de solo lectura.
// ============================================================

const VERSION_API = '2026-10'

const ORIGENES_PERMITIDOS = [
  /^https:\/\/realzastock\.vercel\.app$/,
  /^https:\/\/realzastock-[a-z0-9-]+\.vercel\.app$/,
  /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3})(:\d+)?$/,
]

const corsPara = (req: Request): Record<string, string> => {
  const origen = req.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ORIGENES_PERMITIDOS.some((p) => p.test(origen)) ? origen : 'https://realzastock.vercel.app',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

export interface PiezaDePedido {
  estado: string
  comuna: string | null
  es_adicional: boolean
  tipo: string | null
  cancelado_en: string | null
}

export interface Entrega {
  env: (nombre: string) => string | undefined
  /* El id del usuario si es administrador u operario de Despacho; null si no tiene sesión válida o no lo es. */
  administrador: (token: string) => Promise<string | null>
  piezas: (shopifyOrderId: string) => Promise<PiezaDePedido[]>
  shopify: (query: string, variables: Record<string, unknown>) => Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
  guardar: (shopifyOrderId: string, usuario: string) => Promise<void>
}

export class ErrorEntrega extends Error {
  estado: number
  constructor(mensaje: string, estado = 409) {
    super(mensaje)
    this.estado = estado
  }
}

const CONSULTA_PEDIDO = `query Entrega($id: ID!) {
  order(id: $id) {
    cancelledAt
    displayFulfillmentStatus
    fulfillments(first: 50) { id status displayStatus }
  }
}`

const MARCAR = `mutation Entregado($evento: FulfillmentEventInput!) {
  fulfillmentEventCreate(fulfillmentEvent: $evento) {
    fulfillmentEvent { id status }
    userErrors { field message }
  }
}`

const ES_MANUAL = /^MANUAL-[0-9a-f-]{36}$/

export async function entregar(shopifyOrderId: string, usuario: string, d: Entrega): Promise<void> {
  const piezas = (await d.piezas(shopifyOrderId)).filter((p) => p.cancelado_en === null && (!p.es_adicional || p.tipo === 'COJÍN'))
  if (piezas.length === 0) throw new ErrorEntrega('No se encontró el pedido.', 404)
  if (piezas.some((p) => p.estado === 'por_fabricar')) throw new ErrorEntrega('El pedido tiene muebles sin fabricar.')
  if (piezas.every((p) => p.estado === 'entregado')) return
  if (piezas.some((p) => /^RETIRO/i.test(p.comuna ?? ''))) throw new ErrorEntrega('El retiro en tienda todavía se marca directo en Shopify.')

  if (ES_MANUAL.test(shopifyOrderId)) {
    await d.guardar(shopifyOrderId, usuario)
    return
  }

  const pedido = (await d.shopify(CONSULTA_PEDIDO, { id: shopifyOrderId }))?.order
  if (!pedido) throw new ErrorEntrega('Shopify no encontró el pedido.', 404)
  if (pedido.cancelledAt) throw new ErrorEntrega('El pedido está cancelado en Shopify.')
  const envios = (pedido.fulfillments ?? []).filter((f: { status: string }) => f.status === 'SUCCESS')
  if (pedido.displayFulfillmentStatus !== 'FULFILLED' || envios.length === 0) {
    throw new ErrorEntrega('Primero marca el pedido como preparado en Shopify.')
  }

  /* Los que ya figuran entregados no se repiten (por ejemplo, al reintentar). */
  for (const envio of envios.filter((f: { displayStatus: string }) => f.displayStatus !== 'DELIVERED')) {
    const r = await d.shopify(MARCAR, { evento: { fulfillmentId: envio.id, status: 'DELIVERED' } })
    const errores = r?.fulfillmentEventCreate?.userErrors ?? []
    if (errores.length || !r?.fulfillmentEventCreate?.fulfillmentEvent) {
      throw new ErrorEntrega(`Shopify rechazó el cambio: ${errores.map((e: { message: string }) => e.message).join('; ') || 'sin detalle'}`, 502)
    }
  }

  await d.guardar(shopifyOrderId, usuario)
}

export async function manejar(req: Request, d: Entrega): Promise<Response> {
  const cors = corsPara(req)
  const responder = (cuerpo: unknown, status = 200) =>
    new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } })

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return responder({ error: 'Usa POST.' }, 405)

  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
    const usuario = token ? await d.administrador(token) : null
    if (!usuario) return responder({ error: 'Solo un administrador o el operario de Despacho puede marcar pedidos como entregados.' }, 403)

    const cuerpo = (await req.json().catch(() => null)) as { shopify_order_id?: unknown } | null
    const id = cuerpo?.shopify_order_id
    if (typeof id !== 'string' || !(/^gid:\/\/shopify\/Order\/\d+$/.test(id) || ES_MANUAL.test(id))) return responder({ error: 'Pedido inválido.' }, 400)

    await entregar(id, usuario, d)
    console.log(JSON.stringify({ evento: 'marcar-entregado', pedido: id, ok: true }))
    return responder({ ok: true })
  } catch (err) {
    if (err instanceof ErrorEntrega) return responder({ error: err.message }, err.estado)
    console.error(JSON.stringify({ evento: 'marcar-entregado', error: err instanceof Error ? err.message : 'desconocido' }))
    return responder({ error: 'No se pudo completar. Revisa el pedido en Shopify antes de reintentar.' }, 500)
  }
}

// ------------------------------------------------------------
// Arranque en Supabase (Deno). Las pruebas no ejecutan este bloque.
// ------------------------------------------------------------
declare const Deno: any // eslint-disable-line @typescript-eslint/no-explicit-any

if (typeof Deno !== 'undefined') {
  const { createClient } = await import('npm:@supabase/supabase-js@2')
  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  Deno.serve((req: Request) =>
    manejar(req, {
      env: (nombre) => Deno.env.get(nombre),
      administrador: async (token) => {
        const cliente = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } })
        const { data, error } = await cliente.auth.getUser(token)
        if (error || !data.user) return null
        const { data: fila } = await cliente.from('usuarios').select('rol, estacion').eq('id', data.user.id).single()
        return fila?.rol === 'administrador' || (fila?.rol === 'operario' && fila?.estacion === 'despacho') ? data.user.id : null
      },
      piezas: async (id) => {
        const { data, error } = await admin.from('ordenes_fabricacion').select('estado, comuna, es_adicional, tipo, cancelado_en').eq('shopify_order_id', id)
        if (error) throw new Error(error.message)
        return data as PiezaDePedido[]
      },
      shopify: async (query, variables) => {
        const shop = (Deno.env.get('SHOPIFY_SHOP') ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.myshopify\.com$/, '')
        const clave = Deno.env.get('SHOPIFY_ENTREGA_TOKEN')
        if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(shop) || !clave) throw new ErrorEntrega('Falta configurar la conexión de entrega con Shopify.', 503)
        const res = await fetch(`https://${shop}.myshopify.com/admin/api/${VERSION_API}/graphql.json`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': clave },
          body: JSON.stringify({ query, variables }),
        })
        if (!res.ok) throw new ErrorEntrega(`Shopify respondió HTTP ${res.status}. No se cambió nada en la app.`, 502)
        const json = await res.json()
        if (json.errors?.length) throw new ErrorEntrega(`Shopify devolvió un error: ${String(json.errors[0]?.message).slice(0, 200)}`, 502)
        return json.data
      },
      guardar: async (id, usuario) => {
        const { error } = await admin.rpc('marcar_entregado_pedido', { p_shopify_order_id: id, p_usuario: usuario })
        if (error) throw new ErrorEntrega('Shopify quedó actualizado, pero la app no. Vuelve a marcarlo.', 500)
      },
    }),
  )
}
