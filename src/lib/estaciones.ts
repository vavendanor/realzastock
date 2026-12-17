import type { Estacion } from '../types'

/* Las estaciones del taller, en el orden en que pasa un mueble. */
export const ESTACIONES: Estacion[] = ['corte', 'costura', 'produccion']

export const ESTACION_LABEL: Record<Estacion, string> = {
  corte: 'Corte',
  costura: 'Costura',
  produccion: 'Producción',
}
