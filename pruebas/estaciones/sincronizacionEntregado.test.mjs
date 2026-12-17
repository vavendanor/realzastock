/* La sincronización refleja lo entregado en Shopify (con Shopify y base falsos).
   Correr desde la raíz:  node --import ./pruebas/registrar-ts.mjs pruebas/estaciones/sincronizacionEntregado.test.mjs */
import { entregadoEnShopify, sincronizar } from '../../supabase/functions/sincronizar-shopify/index.ts'
import { contador } from './banco.mjs'

const t = contador(), { chequeo } = t
const envio = (displayStatus, status = 'SUCCESS') => ({ createdAt: '2026-12-01T12:00:00Z', status, displayStatus })
const caso = (estado, ...fulfillments) => entregadoEnShopify({ displayFulfillmentStatus: estado, fulfillments })

chequeo('entregado', caso('FULFILLED', envio('DELIVERED')))
chequeo('retirado', caso('FULFILLED', envio('PICKED_UP')))
chequeo('solo preparado no es entregado', !caso('FULFILLED', envio('FULFILLED')))
chequeo('con un envío sin entregar, no', !caso('FULFILLED', envio('DELIVERED'), envio('IN_TRANSIT')))
chequeo('parcialmente preparado, no', !caso('PARTIALLY_FULFILLED', envio('DELIVERED')))
chequeo('sin envíos, no', !caso('FULFILLED'))
chequeo('un envío anulado no cuenta', caso('FULFILLED', envio('DELIVERED'), envio('CANCELED', 'CANCELLED')))

const pedido = (id, estado) => ({
  id, name: '#1500', createdAt: '2026-12-01T12:00:00Z', updatedAt: '2026-12-02T12:00:00Z', cancelledAt: null, note: null, sourceName: 'web',
  displayFulfillmentStatus: 'FULFILLED', fulfillments: [envio(estado)], customer: null, shippingLine: null, shippingAddress: null, tela: null, patas: null,
  lineItems: { pageInfo: { hasNextPage: false }, nodes: [{ id: `l-${id}`, title: 'Sofá Osorno 170 cm', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 0, variantTitle: null, variant: { selectedOptions: [] }, product: { title: 'Sofá Osorno 170 cm', productType: 'Sofá', description: '' } }] },
})
const entregados = []
const config = { importarDesde: '2026-10-01', ultimaSincronizacion: null, aplicarPreparado: false }
const almacen = {
  leerConfiguracion: async () => config, reservar: async () => config, existentes: async () => [],
  guardarOrdenes: async (filas) => filas.map((f, i) => ({ id: `id${i}`, shopify_line_item_id: f.shopify_line_item_id, unidad: f.unidad })),
  guardarClientes: async () => {}, marcarCanceladas: async () => {}, restaurar: async () => {}, marcarFabricadas: async () => 0,
  marcarEntregado: async (id) => (entregados.push(id), 1), finalizar: async () => {},
}
const shopify = { consultar: async () => ({ orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [pedido('gid://a', 'DELIVERED'), pedido('gid://b', 'FULFILLED')] } }) }
const r = await sincronizar({ dry: false, filas: false, desde: null }, { almacen, shopify, ahora: () => new Date('2026-12-17T12:00:00Z') })
chequeo('la corrida marca solo el pedido entregado', r.ok && entregados.join() === 'gid://a', JSON.stringify([entregados, r.errores]))
entregados.length = 0
await sincronizar({ dry: true, filas: false, desde: null }, { almacen, shopify, ahora: () => new Date('2026-12-17T12:00:00Z') })
chequeo('en modo de prueba (dry) no marca nada', entregados.length === 0)

t.fin()
