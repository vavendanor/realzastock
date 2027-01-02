export type UserRole = 'administrador' | 'operario'

export type Estacion = 'corte' | 'costura' | 'produccion' | 'control_calidad' | 'despacho'

export interface Usuario {
  id: string
  nombre: string
  email: string
  rol: UserRole
  /* Solo los operarios tienen estación. */
  estacion: Estacion | null
  creadoEn: string
}

/* ---- Producción (órdenes de fabricación que llegan de Shopify) ---- */

export type EstadoOrden = 'por_fabricar' | 'fabricado' | 'en_despacho' | 'entregado'

/* b, i, a, c: etapas de fabricación. listo: el mueble terminó. */
export type Etapa = 'b' | 'i' | 'a' | 'c' | 'listo'

/* De dónde vino el pedido en Shopify. "web" es la tienda en línea; todo lo
   demás (pedido de borrador, POS, app móvil...) es un pedido manual. */
export type OrigenOrden = 'tienda_en_linea' | 'manual_shopify' | 'manual'

/* Una orden = un mueble. Aquí NO hay datos personales del cliente: viven en
   otra tabla (DatosClienteOrden) que solo se pide al abrir el detalle. */
export interface OrdenFabricacion {
  id: string
  numero: string
  pedidoNumero: string
  shopifyOrderId: string
  tipo: string | null
  modelo: string | null
  orientacion: string | null
  cm: string | null
  color: string | null
  tela: string | null
  region: string | null
  comuna: string | null
  comunaRevisar: boolean
  patas: string
  /* YYYY-MM-DD en hora de Chile. */
  fechaPedido: string
  /* Desde cuándo se cuenta el plazo de fabricación, si se fijó a mano (null: desde la fecha del pedido). */
  plazoDesde: string | null
  /* Día en que se programó entregar este mueble (YYYY-MM-DD), o en que salió si se despachó sin fecha. Solo lo
     trae la pantalla de Despachos; en las demás consultas es null aunque tenga fecha. */
  despachoProgramado: string | null
  tituloShopify: string | null
  esAdicional: boolean
  /* Estación donde está pendiente (null: sin planificar o ya terminado) y día en que se planificó hacerlo. */
  estacion: Estacion | null
  planificadoPara: string | null
  etapaB: boolean
  etapaI: boolean
  etapaA: boolean
  etapaC: boolean
  listo: boolean
  listoEn: string | null
  estado: EstadoOrden
  canceladoEn: string | null
  /* La nota del pedido sin RUT, teléfonos ni correos. */
  notasProduccion: string | null
  /* Null si Shopify no informó el origen. `origenShopify` es el valor crudo
     (sourceName: "web", "shopify_draft_order", "pos"...). */
  origen: OrigenOrden | null
  origenShopify: string | null
  /* Cuándo salió a despacho. Las órdenes que ya estaban en despacho antes de
     la migración 0013 no lo tienen. */
  despachadoEn: string | null
  actualizadoEn: string
  /* Momento exacto del pedido en Shopify (instante UTC). */
  pedidoCreadoEn: string
  /* Lo último que dijo Shopify de esta unidad ("Preparado"). Solo se guarda
     con la bandera aplicar_preparado encendida. */
  shopifyPreparado: boolean
  /* Quién marcó LISTO: la app o la sincronización con Shopify. Null si no está LISTO. */
  listoOrigen: 'app' | 'shopify' | null
}

export interface DatosClienteOrden {
  cliente: string | null
  telefono: string | null
  /* Texto completo original, con RUT y teléfono. */
  infAdicional: string | null
  direccion: string | null
}
