/* Función marcar-entregado con un Shopify falso: no toca la tienda.
   Correr desde la raíz:  node --import ./pruebas/registrar-ts.mjs pruebas/estaciones/entrega.test.mjs */
import { manejar } from '../../supabase/functions/marcar-entregado/index.ts'
import { contador } from './banco.mjs'

const t = contador(), { chequeo } = t
const PEDIDO = 'gid://shopify/Order/100'
const pieza = (extra = {}) => ({ estado: 'fabricado', comuna: 'Las Condes', es_adicional: false, tipo: 'SOFÁ', cancelado_en: null, ...extra })

function banco({ piezas = [pieza()], estado = 'FULFILLED', envios = [{ id: 'f1', status: 'SUCCESS', displayStatus: 'FULFILLED' }], rechaza = false, admin = 'u1' } = {}) {
  const hechos = { eventos: [], guardado: [] }
  const d = {
    env: () => undefined,
    administrador: async () => admin,
    piezas: async () => piezas,
    shopify: async (query, variables) => {
      if (query.startsWith('query')) return { order: { cancelledAt: null, displayFulfillmentStatus: estado, fulfillments: envios } }
      hechos.eventos.push(variables.evento)
      return { fulfillmentEventCreate: rechaza ? { fulfillmentEvent: null, userErrors: [{ message: 'no permitido' }] } : { fulfillmentEvent: { id: 'e1' }, userErrors: [] } }
    },
    guardar: async (id, usuario) => void hechos.guardado.push([id, usuario]),
  }
  return { d, hechos }
}

async function llamar(opciones, cuerpo = { shopify_order_id: PEDIDO }, cabeceras = { Authorization: 'Bearer x' }) {
  const { d, hechos } = banco(opciones)
  const res = await manejar(new Request('https://f.local', { method: 'POST', headers: cabeceras, body: JSON.stringify(cuerpo) }), d)
  return { status: res.status, ...(await res.json()), hechos }
}
const sinCambios = (r) => r.hechos.eventos.length === 0 && r.hechos.guardado.length === 0

let r = await llamar()
chequeo('marca el envío como entregado en Shopify y después en la app', r.ok && r.hechos.eventos[0].status === 'DELIVERED' && r.hechos.eventos[0].fulfillmentId === 'f1' && r.hechos.guardado[0][1] === 'u1')
r = await llamar({}, undefined, {})
chequeo('sin sesión no hace nada', r.status === 403 && sinCambios(r))
r = await llamar({ admin: null })
chequeo('quien no es administrador no hace nada', r.status === 403 && sinCambios(r))
r = await llamar({}, { shopify_order_id: '100; drop' })
chequeo('rechaza un identificador inválido', r.status === 400 && sinCambios(r))
r = await llamar({ piezas: [pieza(), pieza({ estado: 'por_fabricar' })] })
chequeo('no entrega si falta un mueble', /sin fabricar/.test(r.error) && sinCambios(r))
r = await llamar({ piezas: [pieza(), pieza({ estado: 'por_fabricar', es_adicional: true, tipo: 'PATAS' })] })
chequeo('las líneas adicionales no bloquean', r.ok === true)
r = await llamar({ piezas: [pieza({ comuna: 'RETIRO TIENDA' })] })
chequeo('el retiro en tienda no se toca', /retiro/i.test(r.error) && sinCambios(r))
r = await llamar({ estado: 'PARTIALLY_FULFILLED' })
chequeo('exige que esté preparado en Shopify', /preparado/.test(r.error) && sinCambios(r))
r = await llamar({ rechaza: true })
chequeo('si Shopify rechaza, la app no cambia', /rechazó/.test(r.error) && r.hechos.guardado.length === 0)
r = await llamar({ envios: [{ id: 'f1', status: 'SUCCESS', displayStatus: 'DELIVERED' }] })
chequeo('si Shopify ya lo tenía entregado, solo actualiza la app', r.ok && r.hechos.eventos.length === 0 && r.hechos.guardado.length === 1)
r = await llamar({}, { shopify_order_id: 'MANUAL-2f1c9a52-0b53-4d6f-9a0e-3c7d0e6b1a11' })
chequeo('un pedido manual se entrega solo en la app, sin tocar Shopify', r.ok && r.hechos.eventos.length === 0 && r.hechos.guardado.length === 1)
r = await llamar({ piezas: [pieza({ estado: 'por_fabricar' })] }, { shopify_order_id: 'MANUAL-2f1c9a52-0b53-4d6f-9a0e-3c7d0e6b1a11' })
chequeo('el manual tampoco se entrega si falta un mueble', /sin fabricar/.test(r.error) && sinCambios(r))

t.fin()
