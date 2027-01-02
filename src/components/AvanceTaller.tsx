import { PackageCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { marcarEntregado } from '../lib/entrega'
import { CASILLAS, ESTACION_LABEL, ESTACIONES } from '../lib/estaciones'
import { formatearFechaPedido, listarAvance, listarDevoluciones, moverAEstacion, type AvanceDeEstacion, type Devolucion } from '../lib/ordenes'
import { opcionesDeEstacion } from '../lib/usuarios'
import type { Estacion, OrdenFabricacion } from '../types'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { Dialogo } from './ui/Dialogo'
import { Select } from './ui/Select'

interface Props {
  orden: OrdenFabricacion
  hermanas: OrdenFabricacion[]
  alCambiar: () => void
}

const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' })
const esPieza = (o: OrdenFabricacion) => !o.esAdicional || o.tipo === 'COJÍN'

/* Por dónde va el mueble, devolverlo a una estación y marcar el pedido como entregado. */
export function AvanceTaller({ orden, hermanas, alCambiar }: Props) {
  const [avance, setAvance] = useState<AvanceDeEstacion[]>([])
  const [devoluciones, setDevoluciones] = useState<Devolucion[]>([])
  const [estacion, setEstacion] = useState<Estacion>('corte')
  const [pregunta, setPregunta] = useState<'mover' | 'entregar' | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    listarAvance(orden.id)
      .then(setAvance)
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudo leer el avance'))
    listarDevoluciones(orden.id)
      .then(setDevoluciones)
      .catch(() => setDevoluciones([]))
  }, [orden.id, orden.actualizadoEn])

  const cancelada = orden.canceladoEn !== null
  const piezas = [orden, ...hermanas].filter((o) => o.canceladoEn === null && esPieza(o))
  const fabricados = piezas.filter((o) => o.estado === 'fabricado' || o.estado === 'en_despacho')
  const sinFabricar = piezas.filter((o) => o.estado === 'por_fabricar')
  const esRetiro = /^RETIRO/i.test(orden.comuna ?? '')

  const hacer = async (accion: () => Promise<void>) => {
    setPregunta(null)
    setError(null)
    setOcupado(true)
    try {
      await accion()
      alCambiar()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar')
    } finally {
      setOcupado(false)
    }
  }

  const subtitulo =
    orden.estado !== 'por_fabricar'
      ? undefined
      : orden.estacion && orden.planificadoPara
        ? `En ${ESTACION_LABEL[orden.estacion]}, planificado para el ${formatearFechaPedido(orden.planificadoPara)}`
        : 'Sin planificar'

  return (
    <Card title="Avance en el taller" subtitle={subtitulo}>
      {ESTACIONES.map((e) => {
        const fila = avance.find((a) => a.estacion === e)
        return (
          <div key={e} data-avance={e} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-3)', padding: 'var(--space-3) 0', borderTop: '1px solid var(--border-hairline)' }}>
            <strong style={{ font: 'var(--type-body-strong)', color: 'var(--text-strong)', minWidth: 90 }}>{ESTACION_LABEL[e]}</strong>
            {CASILLAS[e].map(({ letra: l, texto }) => (
              <span key={l} style={{ font: 'var(--type-label)', color: fila?.[l] ? 'var(--state-success)' : 'var(--text-faint)' }}>
                {texto} {fila?.[l] ? '✓' : '·'}
                {fila?.[l] && fila[`${l}_por`] && <span style={{ font: 'var(--type-caption)', color: 'var(--text-muted)' }}> {fila[`${l}_por`]}</span>}
              </span>
            ))}
            <span style={{ font: 'var(--type-caption)', color: 'var(--text-muted)', marginLeft: 'auto' }}>
              {fila?.listo_en ? `Listo ${fechaHora(fila.listo_en)}${fila.listo_por ? ` · lo pasó ${fila.listo_por}` : ''}` : ''}
              {fila?.faltantes.length ? ` · sin marcar: ${fila.faltantes.join(', ')}` : ''}
            </span>
          </div>
        )
      })}

      {devoluciones.length > 0 && (
        <div data-devoluciones style={{ padding: 'var(--space-3) 0', borderTop: '1px solid var(--border-hairline)' }}>
          <strong style={{ font: 'var(--type-body-strong)', color: 'var(--text-strong)' }}>Devoluciones del operario</strong>
          {devoluciones.map((d) => (
            <div key={d.creado_en} style={{ font: 'var(--type-caption)', color: 'var(--text-body)', marginTop: 4 }}>
              {ESTACION_LABEL[d.estacion]} · {fechaHora(d.creado_en)}
              {d.quien ? ` · ${d.quien}` : ''} · {d.motivo ? `"${d.motivo}"` : 'sin motivo'}
            </div>
          ))}
        </div>
      )}

      {!cancelada && esPieza(orden) && orden.estado !== 'entregado' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 'var(--space-3)', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--border-hairline)' }}>
          <Select label="Devolver o mover a" value={estacion} onChange={(e) => setEstacion(e.target.value as Estacion)} options={opcionesDeEstacion()} />
          <Button variant="secondary" disabled={ocupado} onClick={() => setPregunta('mover')}>
            Mover ahí
          </Button>
        </div>
      )}

      {!cancelada && fabricados.length > 0 && (
        <div style={{ paddingTop: 'var(--space-4)', marginTop: 'var(--space-4)', borderTop: '1px solid var(--border-hairline)' }}>
          <Button variant="success" iconLeft={<PackageCheck size={17} />} disabled={ocupado || sinFabricar.length > 0 || esRetiro} onClick={() => setPregunta('entregar')}>
            {ocupado ? 'Actualizando...' : 'Marcar pedido entregado'}
          </Button>
          {(sinFabricar.length > 0 || esRetiro) && (
            <p style={{ font: 'var(--type-caption)', color: 'var(--text-muted)', marginTop: 'var(--space-2)' }}>
              {esRetiro ? 'El retiro en tienda todavía se marca directo en Shopify.' : `El pedido se entrega completo: falta fabricar ${sinFabricar.map((o) => o.numero).join(', ')}.`}
            </p>
          )}
        </div>
      )}

      {orden.estado === 'entregado' && <p style={{ font: 'var(--type-caption)', color: 'var(--text-muted)', marginTop: 'var(--space-3)' }}>Este mueble ya fue entregado.</p>}

      {error && (
        <p role="alert" style={{ font: 'var(--type-body)', color: 'var(--state-danger)', marginTop: 'var(--space-3)' }}>
          {error}
        </p>
      )}

      {pregunta && (
        <Dialogo
          titulo={pregunta === 'mover' ? `Mover a ${ESTACION_LABEL[estacion]}` : '¿Marcar el pedido como entregado?'}
          alCancelar={() => setPregunta(null)}
          acciones={
            <>
              <Button variant="secondary" data-inicial onClick={() => setPregunta(null)}>
                Cancelar
              </Button>
              <Button
                variant={pregunta === 'entregar' ? 'success' : 'accent'}
                onClick={() => void hacer(() => (pregunta === 'mover' ? moverAEstacion([orden.id], estacion) : marcarEntregado(orden.shopifyOrderId)))}
              >
                {pregunta === 'mover' ? 'Sí, mover' : 'Sí, marcar entregado'}
              </Button>
            </>
          }
        >
          {pregunta === 'mover' ? (
            `Se borran las marcas de ${ESTACION_LABEL[estacion]} y de las estaciones siguientes.`
          ) : (
            <>
              El pedido {orden.pedidoNumero} ({piezas.length} {piezas.length === 1 ? 'mueble' : 'muebles'}) quedará como {orden.shopifyOrderId.startsWith('MANUAL-') ? <strong>entregado (pedido manual: no se cambia nada en Shopify)</strong> : <><strong>entregado en Shopify</strong>. Shopify puede avisar al cliente.</>}
            </>
          )}
        </Dialogo>
      )}
    </Card>
  )
}
