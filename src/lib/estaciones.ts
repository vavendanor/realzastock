import type { Estacion } from '../types'

/* Las estaciones donde se trabaja cada mueble, en el orden en que pasa. Despacho es aparte: trabaja con
   pedidos completos (mira sus datos y los marca como entregados), no con casillas por mueble. */
export const ESTACIONES: Estacion[] = ['corte', 'costura', 'produccion', 'control_calidad']

/* Todas las estaciones a las que se puede asignar una cuenta de operario. */
export const ESTACIONES_DE_CUENTA: Estacion[] = [...ESTACIONES, 'despacho']

export const ESTACION_LABEL: Record<Estacion, string> = {
  corte: 'Corte',
  costura: 'Costura',
  produccion: 'Producción',
  control_calidad: 'Control de calidad',
  despacho: 'Despacho',
}

/* Posición de la estación en el flujo (para saber si un mueble ya la pasó). */
export const posicionDeEstacion = (e: Estacion) => ESTACIONES_DE_CUENTA.indexOf(e)

/* Las casillas que marca el operario en cada estación (en la base de datos son b, i, a, c). */
export type Letra = 'b' | 'i' | 'a' | 'c'
export interface Casilla {
  letra: Letra
  texto: string
}
const BIAC: Casilla[] = [
  { letra: 'b', texto: 'B' },
  { letra: 'i', texto: 'I' },
  { letra: 'a', texto: 'A' },
  { letra: 'c', texto: 'C' },
]
export const CASILLAS: Record<Estacion, Casilla[]> = {
  corte: BIAC,
  costura: BIAC,
  produccion: BIAC,
  control_calidad: [
    { letra: 'b', texto: 'Probado' },
    { letra: 'i', texto: 'Embalado' },
    { letra: 'a', texto: 'Etiquetado' },
  ],
  despacho: [],
}
