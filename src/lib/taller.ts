import { supabase } from './supabaseClient'

/* Lo que ve y hace un operario. Todo pasa por funciones de la base de datos que solo
   entregan y cambian los muebles de SU estación (migración 0021). */

import { CASILLAS, type Letra } from './estaciones'
import type { Estacion } from '../types'

export type { Letra }

export interface PiezaEstacion {
  id: string
  numero: string
  tipo: string | null
  modelo: string | null
  orientacion: string | null
  cm: string | null
  color: string | null
  tela: string | null
  patas: string
  comuna: string | null
  /* Nota del pedido sin RUT, teléfonos ni correos. */
  notas: string | null
  planificado_para: string | null
  atrasado: boolean
  /* Ya se le dio "listo" hoy en esta estación y todavía se puede deshacer. */
  terminado: boolean
  b: boolean
  i: boolean
  a: boolean
  c: boolean
  /* Dirección completa (sin nombre, RUT ni teléfono) y región. */
  direccion: string | null
  region: string | null
  /* Para contar los días hábiles transcurridos. */
  fecha_pedido: string
  plazo_desde: string | null
  /* Solo en Corte: otros muebles de igual modelo y medida que todavía no pasan por Corte. */
  similares: { numero: string; dia: string | null }[] | null
}

/* Las casillas de la estación que faltan por marcar, con el nombre que ve el operario. */
export const letrasFaltantes = (p: Pick<PiezaEstacion, Letra>, estacion: Estacion) => CASILLAS[estacion].filter((c) => !p[c.letra]).map((c) => c.texto)

export async function listarPiezasDeEstacion(): Promise<PiezaEstacion[]> {
  const { data, error } = await supabase.rpc('estacion_piezas')
  if (error) throw new Error(error.message)
  return (data ?? []) as PiezaEstacion[]
}

async function llamar(funcion: string, args: Record<string, unknown>) {
  const { error } = await supabase.rpc(funcion, args)
  if (error) throw new Error(error.message)
}

export const marcarLetra = (id: string, letra: Letra, valor: boolean) => llamar('estacion_marcar', { p_orden_id: id, p_letra: letra, p_valor: valor })
export const darListo = (id: string, confirmado: boolean) => llamar('estacion_listo', { p_orden_id: id, p_confirmado: confirmado })
export const deshacerListo = (id: string, motivo = '') => llamar('estacion_deshacer', { p_orden_id: id, p_motivo: motivo.trim() || null })


/* Un pedido listo para despachar: todos sus muebles ya pasaron por Control de calidad. Solo lo entrega la
   base de datos a las cuentas de Despacho y a los administradores (migración 0028). */
export interface PedidoDespacho {
  shopify_order_id: string
  pedido_numero: string
  cliente: string | null
  telefono: string | null
  direccion: string | null
  comuna: string | null
  region: string | null
  notas: string | null
  muebles: { numero: string; tipo: string | null; modelo: string | null; cm: string | null; orientacion: string | null; tela: string | null; patas: string | null; estado: string }[]
}

export async function listarPedidosDespacho(): Promise<PedidoDespacho[]> {
  const { data, error } = await supabase.rpc('despacho_pedidos')
  if (error) throw new Error(error.message)
  return (data ?? []) as PedidoDespacho[]
}
