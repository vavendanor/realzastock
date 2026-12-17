import type { OrdenFabricacion } from '../types'
import { hoyEnChile } from './diasHabiles'
import { construirFilasHoja, descargarArchivo, generarLibroHoja, nombreArchivoHoja } from './excelHoja'
import { leerCalendario } from './feriados'

/* El Excel que se imprime para cada área: los muebles elegidos, con B, I, A, C y LISTO en blanco
   para marcarlos a mano. No lleva nombre, teléfono ni dirección del cliente. */
export const sinMarcas = (o: OrdenFabricacion): OrdenFabricacion => ({ ...o, etapaB: false, etapaI: false, etapaA: false, etapaC: false, listo: false })

export async function exportarPlan(ordenes: readonly OrdenFabricacion[]): Promise<void> {
  const hoy = hoyEnChile()
  const datos = construirFilasHoja(ordenes.map(sinMarcas), await leerCalendario(), hoy)
  if (datos.filas.length === 0) throw new Error('Lo elegido no tiene muebles ni cojines que imprimir.')
  descargarArchivo(await generarLibroHoja(datos, hoy), nombreArchivoHoja('Producción', hoy))
}
