import { CalendarPlus, FileSpreadsheet } from 'lucide-react'
import { useState } from 'react'
import { hoyEnChile } from '../lib/diasHabiles'
import { ESTACION_LABEL, posicionDeEstacion } from '../lib/estaciones'
import { exportarPlan } from '../lib/excelPlan'
import { planificarEnEstacion, planificarMuebles } from '../lib/ordenes'
import { opcionesDeEstacion } from '../lib/usuarios'
import type { Estacion, OrdenFabricacion } from '../types'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { Dialogo } from './ui/Dialogo'
import { Input } from './ui/Input'
import { Select } from './ui/Select'

interface Props {
  elegidas: OrdenFabricacion[]
  filtradas: number
  alElegirFiltradas: () => void
  alLimpiar: () => void
  /* Algo cambió en el servidor: limpiar la selección y volver a pedir los datos. */
  alHacer: () => void
}

/* Lo que el administrador hace con los muebles elegidos. */
export function BarraPlan({ elegidas, filtradas, alElegirFiltradas, alLimpiar, alHacer }: Props) {
  const hoy = hoyEnChile()
  const [fecha, setFecha] = useState(hoy)
  /* Vacío: cada mueble sigue en su estación (los que no tenían, parten en Corte). */
  const [estacion, setEstacion] = useState<Estacion | ''>('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmarMover, setConfirmarMover] = useState(false)
  const ids = elegidas.map((o) => o.id)
  /* Los que ya pasaron de la estación elegida: vuelven a ella y se borran sus marcas. */
  const conMarcas = estacion ? elegidas.filter((o) => o.estacion !== null && posicionDeEstacion(o.estacion) > posicionDeEstacion(estacion)) : []

  const planificar = () =>
    hacer(async () => {
      if (estacion) await planificarEnEstacion(elegidas, estacion, fecha)
      else await planificarMuebles(ids, fecha)
    })

  const hacer = async (accion: () => Promise<void>, cambia = true) => {
    setError(null)
    setOcupado(true)
    try {
      await accion()
      if (cambia) alHacer()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <Card padding="var(--space-4) var(--space-5)">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 'var(--space-3)' }}>
        <span style={{ font: 'var(--type-body-strong)', color: 'var(--text-strong)', marginRight: 'auto', alignSelf: 'center' }}>
          {elegidas.length} {elegidas.length === 1 ? 'mueble elegido' : 'muebles elegidos'}
        </span>
        {elegidas.length === 0 ? (
          <Button size="sm" variant="ghost" disabled={filtradas === 0} onClick={alElegirFiltradas}>
            Elegir los {filtradas} de la lista
          </Button>
        ) : (
          <>
            <Input label="Día" type="date" size="sm" min={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} />
            <Select
              label="Estación"
              size="sm"
              value={estacion}
              onChange={(e) => setEstacion(e.target.value as Estacion | '')}
              options={[{ value: '', label: 'La que tiene' }, ...opcionesDeEstacion()]}
            />
            <Button
              size="sm"
              variant="accent"
              iconLeft={<CalendarPlus size={15} />}
              disabled={ocupado || !fecha}
              onClick={() => (conMarcas.length ? setConfirmarMover(true) : void planificar())}
            >
              Planificar
            </Button>
            <Button size="sm" variant="secondary" disabled={ocupado} onClick={() => void hacer(() => planificarMuebles(ids, null))}>
              Quitar del plan
            </Button>
            <Button size="sm" variant="secondary" iconLeft={<FileSpreadsheet size={15} />} disabled={ocupado} onClick={() => void hacer(() => exportarPlan(elegidas), false)}>
              Excel
            </Button>
            <Button size="sm" variant="ghost" onClick={alLimpiar}>
              Quitar selección
            </Button>
          </>
        )}
      </div>
      {error && (
        <p role="alert" style={{ font: 'var(--type-caption)', color: 'var(--state-danger)', marginTop: 'var(--space-3)' }}>
          {error}
        </p>
      )}
      {confirmarMover && estacion && (
        <Dialogo
          titulo={`Pasar a ${ESTACION_LABEL[estacion]}`}
          alCancelar={() => setConfirmarMover(false)}
          acciones={
            <>
              <Button variant="secondary" data-inicial onClick={() => setConfirmarMover(false)}>
                Cancelar
              </Button>
              <Button
                variant="accent"
                onClick={() => {
                  setConfirmarMover(false)
                  void planificar()
                }}
              >
                Sí, planificar
              </Button>
            </>
          }
        >
          {conMarcas.length} {conMarcas.length === 1 ? 'mueble ya está' : 'muebles ya están'} en una estación más adelante y {conMarcas.length === 1 ? 'volverá' : 'volverán'} a {ESTACION_LABEL[estacion]}. Se borran las marcas de esa estación y de las siguientes.
        </Dialogo>
      )}
    </Card>
  )
}
