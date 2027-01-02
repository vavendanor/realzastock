import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Shell } from '../components/layout/Shell'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Dialogo } from '../components/ui/Dialogo'
import { Input } from '../components/ui/Input'
import { diaDeSemana, hoyEnChile, sumarDias } from '../lib/diasHabiles'
import { ESTACION_LABEL, ESTACIONES, posicionDeEstacion } from '../lib/estaciones'
import {
  FILTROS_ORDENES_VACIOS,
  formatearFechaPedido,
  listarOrdenes,
  listarPlanEstacion,
  planificarEnEstacion,
  planificarEstacion,
} from '../lib/ordenes'
import type { Estacion, OrdenFabricacion } from '../types'

const NOMBRES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const mensaje = (err: unknown) => (err instanceof Error ? err.message : 'No se pudo completar. No se cambió nada.')

const resumen = (o: OrdenFabricacion) => [o.modelo, o.cm, o.tela].filter(Boolean).join(' · ') || '—'

/* Plan semanal de cada estación. El administrador ve una semana por estación y puede añadir muebles a un día
   desde aquí o desde la Vista general. Cada estación tiene su propio día para el mismo mueble (corte el lunes,
   costura el martes...). Un mueble está en una sola estación a la vez. */
export function Planificacion() {
  const hoy = hoyEnChile()
  const [estacion, setEstacion] = useState<Estacion>('corte')
  const [semanas, setSemanas] = useState(0)
  const lunes = sumarDias(hoy, -((diaDeSemana(hoy) + 6) % 7) + semanas * 7)
  const dias = NOMBRES.map((nombre, i) => ({ nombre, fecha: sumarDias(lunes, i) }))
  const sabado = dias[5].fecha

  const [plan, setPlan] = useState<OrdenFabricacion[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [anadirA, setAnadirA] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    setCargando(true)
    try {
      setPlan(await listarPlanEstacion(estacion, sabado))
      setError(null)
    } catch (err) {
      setError(mensaje(err))
    } finally {
      setCargando(false)
    }
  }, [estacion, sabado])

  useEffect(() => {
    void cargar()
  }, [cargar, version])

  const recargar = () => setVersion((v) => v + 1)
  const atrasados = plan.filter((o) => o.planificadoPara && o.planificadoPara < lunes)
  const deDia = (fecha: string) => plan.filter((o) => o.planificadoPara === fecha)

  const cambiar = async (accion: () => Promise<void>) => {
    try {
      await accion()
      recargar()
    } catch (err) {
      setError(mensaje(err))
    }
  }

  const fila = (o: OrdenFabricacion, conDias: boolean) => (
    <div key={o.id} data-mueble={o.numero} style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-2)', padding: 'var(--space-2) 0', borderTop: '1px solid var(--border-hairline)' }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="rh-num" style={{ font: 'var(--type-body-strong)', color: 'var(--text-strong)' }}>{o.numero}</div>
        <div style={{ font: 'var(--type-caption)', color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>{resumen(o)}</div>
        {conDias && (
          <select
            aria-label={`Cambiar el día de ${o.numero}`}
            value=""
            onChange={(e) => e.target.value && void cambiar(() => planificarEstacion([o.id], estacion, e.target.value))}
            style={{ marginTop: 4, font: 'var(--type-caption)', padding: '2px 4px', border: '1px solid var(--border-default)', borderRadius: 'var(--radius-sm)', background: 'var(--surface-card)' }}
          >
            <option value="">Cambiar día…</option>
            {dias.filter((d) => d.fecha >= hoy && d.fecha !== o.planificadoPara).map((d) => (
              <option key={d.fecha} value={d.fecha}>{d.nombre} {formatearFechaPedido(d.fecha).slice(0, 5)}</option>
            ))}
          </select>
        )}
      </div>
      <button
        type="button"
        aria-label={`Quitar ${o.numero} del plan`}
        title="Quitar del plan"
        onClick={() => void cambiar(() => planificarEstacion([o.id], estacion, null))}
        style={{ border: 0, background: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}
      >
        <X size={16} />
      </button>
    </div>
  )

  return (
    <Shell eyebrow="OPERACIÓN" title="Planificación">
      <div role="tablist" aria-label="Estación" style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        {ESTACIONES.map((e) => (
          <Button key={e} role="tab" aria-selected={estacion === e} variant={estacion === e ? 'accent' : 'secondary'} onClick={() => setEstacion(e)}>
            {ESTACION_LABEL[e]}
          </Button>
        ))}
      </div>

      <Card
        title={`Semana de ${ESTACION_LABEL[estacion]}`}
        subtitle={`${formatearFechaPedido(lunes)} al ${formatearFechaPedido(sabado)}`}
        actions={
          <>
            <Button size="sm" variant="ghost" aria-label="Semana anterior" onClick={() => setSemanas((n) => n - 1)}>
              <ChevronLeft size={16} />
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setSemanas(0)}>
              Hoy
            </Button>
            <Button size="sm" variant="ghost" aria-label="Semana siguiente" onClick={() => setSemanas((n) => n + 1)}>
              <ChevronRight size={16} />
            </Button>
          </>
        }
      >
        {error && (
          <p role="alert" style={{ font: 'var(--type-body)', color: 'var(--state-danger)', marginBottom: 'var(--space-3)' }}>{error}</p>
        )}

        {atrasados.length > 0 && (
          <div data-atrasados style={{ marginBottom: 'var(--space-4)', padding: 'var(--space-3)', background: 'var(--state-danger-soft)', borderRadius: 'var(--radius-sm)' }}>
            <strong style={{ font: 'var(--type-body-strong)', color: 'var(--state-danger)' }}>
              Atrasados en {ESTACION_LABEL[estacion]}: {atrasados.length}
            </strong>
            {atrasados.map((o) => (
              <div key={o.id} style={{ font: 'var(--type-caption)', color: 'var(--text-body)', marginTop: 4 }}>
                <span className="rh-num" style={{ font: 'var(--type-body-strong)' }}>{o.numero}</span> · {resumen(o)} · planificado {formatearFechaPedido(o.planificadoPara ?? '')}
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 'var(--space-3)' }}>
          {dias.map((d) => {
            const lista = deDia(d.fecha)
            const pasado = d.fecha < hoy
            return (
              <div
                key={d.fecha}
                data-dia={d.fecha}
                style={{
                  padding: 'var(--space-3)',
                  borderRadius: 'var(--radius-sm)',
                  border: `2px solid ${d.fecha === hoy ? 'var(--action-accent)' : 'var(--border-hairline)'}`,
                  background: pasado ? 'var(--arena-200)' : 'var(--state-success-soft)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <div>
                    <div style={{ font: 'var(--type-body-strong)', color: 'var(--text-strong)' }}>{d.nombre}</div>
                    <div className="rh-num" style={{ font: 'var(--type-caption)', color: 'var(--text-muted)' }}>{formatearFechaPedido(d.fecha).slice(0, 5)}</div>
                  </div>
                  <span className="rh-num" style={{ font: 'var(--type-h3)', color: 'var(--text-strong)' }}>{lista.length}</span>
                </div>
                <div style={{ marginTop: 'var(--space-2)' }}>
                  {lista.map((o) => fila(o, !pasado))}
                  {!cargando && lista.length === 0 && <div style={{ font: 'var(--type-caption)', color: 'var(--text-faint)', padding: 'var(--space-2) 0' }}>Sin muebles</div>}
                </div>
                {!pasado && (
                  <Button size="sm" variant="secondary" fullWidth iconLeft={<Plus size={15} />} aria-label={`Añadir a ${d.nombre}`} onClick={() => setAnadirA(d.fecha)} style={{ marginTop: 'var(--space-2)' }}>
                    Añadir
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      </Card>

      {anadirA && (
        <DialogoAnadir
          estacion={estacion}
          fecha={anadirA}
          yaEnElDia={deDia(anadirA).map((o) => o.id)}
          alCerrar={() => setAnadirA(null)}
          alAnadir={() => {
            setAnadirA(null)
            recargar()
          }}
        />
      )}
    </Shell>
  )
}

function DialogoAnadir({ estacion, fecha, yaEnElDia, alCerrar, alAnadir }: { estacion: Estacion; fecha: string; yaEnElDia: string[]; alCerrar: () => void; alAnadir: () => void }) {
  const [busqueda, setBusqueda] = useState('')
  const [lista, setLista] = useState<OrdenFabricacion[]>([])
  const [elegidas, setElegidas] = useState<Map<string, OrdenFabricacion>>(new Map())
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const claveDia = yaEnElDia.join(',')
  useEffect(() => {
    let vigente = true
    const espera = window.setTimeout(() => {
      listarOrdenes({ ...FILTROS_ORDENES_VACIOS, estado: 'por_fabricar', busqueda })
        .then((r) => vigente && setLista(r.ordenes.filter((o) => !claveDia.includes(o.id))))
        .catch((err) => vigente && setError(mensaje(err)))
    }, 250)
    return () => {
      vigente = false
      window.clearTimeout(espera)
    }
  }, [busqueda, claveDia])

  const alternar = (o: OrdenFabricacion) =>
    setElegidas((m) => {
      const n = new Map(m)
      if (n.has(o.id)) n.delete(o.id)
      else n.set(o.id, o)
      return n
    })

  /* Los que ya pasaron de esta estación: vuelven a ella y se borran sus marcas. */
  const cambiaEstacion = [...elegidas.values()].filter((o) => o.estacion !== null && posicionDeEstacion(o.estacion) > posicionDeEstacion(estacion))

  const confirmar = async () => {
    setOcupado(true)
    setError(null)
    try {
      await planificarEnEstacion([...elegidas.values()], estacion, fecha)
      alAnadir()
    } catch (err) {
      setError(mensaje(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <Dialogo
      titulo={`Añadir a ${ESTACION_LABEL[estacion]} · ${formatearFechaPedido(fecha)}`}
      alCancelar={alCerrar}
      acciones={
        <>
          <Button variant="secondary" onClick={alCerrar}>
            Cancelar
          </Button>
          <Button variant="accent" disabled={ocupado || elegidas.size === 0} onClick={() => void confirmar()}>
            {elegidas.size ? `Añadir ${elegidas.size}` : 'Añadir'}
          </Button>
        </>
      }
    >
      <Input label="Buscar por N° de pedido" placeholder="Ej: 1501" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
      <div style={{ maxHeight: 280, overflowY: 'auto', marginTop: 'var(--space-3)' }}>
        {lista.map((o) => (
          <label key={o.id} style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center', padding: 'var(--space-2) 0', borderTop: '1px solid var(--border-hairline)', cursor: 'pointer' }}>
            <input type="checkbox" aria-label={`Elegir ${o.numero}`} checked={elegidas.has(o.id)} onChange={() => alternar(o)} style={{ width: 20, height: 20, accentColor: 'var(--action-accent)' }} />
            <span style={{ minWidth: 0 }}>
              <span className="rh-num" style={{ font: 'var(--type-body-strong)' }}>{o.numero}</span>
              <span style={{ display: 'block', font: 'var(--type-caption)', color: 'var(--text-muted)' }}>
                {resumen(o)} · {o.estacion && o.planificadoPara ? `ahora en ${ESTACION_LABEL[o.estacion]} ${formatearFechaPedido(o.planificadoPara).slice(0, 5)}` : 'sin planificar'}
              </span>
            </span>
          </label>
        ))}
        {lista.length === 0 && <p style={{ font: 'var(--type-caption)', color: 'var(--text-muted)' }}>No hay muebles por fabricar con ese número.</p>}
      </div>
      {cambiaEstacion.length > 0 && (
        <p style={{ font: 'var(--type-caption)', color: 'var(--text-muted)', marginTop: 'var(--space-3)' }}>
          {cambiaEstacion.length} {cambiaEstacion.length === 1 ? 'mueble vuelve' : 'muebles vuelven'} a {ESTACION_LABEL[estacion]}: se borran las marcas de esa estación y de las siguientes.
        </p>
      )}
      {error && <p role="alert" style={{ font: 'var(--type-body)', color: 'var(--state-danger)', marginTop: 'var(--space-3)' }}>{error}</p>}
    </Dialogo>
  )
}
