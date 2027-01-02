import { useEffect, useState } from 'react'
import { hoyEnChile } from '../lib/diasHabiles'
import { ESTACION_LABEL, ESTACIONES } from '../lib/estaciones'
import { crearPedidoManual, FILTROS_ORDENES_VACIOS, listarOrdenes, type DatosPedidoManual } from '../lib/ordenes'
import type { Estacion, OrdenFabricacion } from '../types'
import { Button } from './ui/Button'
import { Dialogo } from './ui/Dialogo'
import { Input } from './ui/Input'
import { Select } from './ui/Select'

const TIPOS = ['SOFÁ', 'SOFÁ EN L', 'SOFÁ CAMA', 'POLTRONA', 'COJÍN']
const MODELOS = ['VALENCIA', 'OSORNO', 'CHILLÁN', 'FRUTILLAR', 'VILLARRICA', 'MENDOZA']

const resumen = (o: OrdenFabricacion) => [o.tipo, o.modelo, o.cm, o.tela].filter(Boolean).join(' · ') || '—'
const mensaje = (err: unknown) => (err instanceof Error ? err.message : 'No se pudo crear el pedido. No se cambió nada.')

interface Props {
  alCerrar: () => void
  alCrear: (numero: string) => void
}

/* Pedido manual: un mueble devuelto que se arregla y vuelve a pasar por las estaciones. El administrador elige en
   qué estación parte. Puede copiar un pedido existente (buscándolo por su número) o escribirlo a mano. Nunca
   escribe en Shopify: el pedido queda con origen "Manual" y el sufijo -R en su número. */
export function NuevoPedidoManual({ alCerrar, alCrear }: Props) {
  const hoy = hoyEnChile()
  const [busqueda, setBusqueda] = useState('')
  const [resultados, setResultados] = useState<OrdenFabricacion[]>([])
  const [base, setBase] = useState<OrdenFabricacion | null>(null)
  const [datos, setDatos] = useState<DatosPedidoManual>({})
  const [estacion, setEstacion] = useState<Estacion>('corte')
  const [dia, setDia] = useState(hoy)
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!busqueda.trim()) return
    let vigente = true
    const espera = window.setTimeout(() => {
      listarOrdenes({ ...FILTROS_ORDENES_VACIOS, busqueda })
        .then((r) => vigente && setResultados(r.ordenes.filter((o) => !o.esAdicional || o.tipo === 'COJÍN').slice(0, 8)))
        .catch((err) => vigente && setError(mensaje(err)))
    }, 250)
    return () => {
      vigente = false
      window.clearTimeout(espera)
    }
  }, [busqueda])

  const campo = (k: keyof DatosPedidoManual) => ({
    value: datos[k] ?? '',
    onChange: (e: { target: { value: string } }) => setDatos((d) => ({ ...d, [k]: e.target.value })),
  })

  const elegir = (o: OrdenFabricacion | null) => {
    setBase(o)
    setDatos(
      o
        ? { tipo: o.tipo ?? '', modelo: o.modelo ?? '', cm: o.cm ?? '', orientacion: o.orientacion && o.orientacion !== 'ninguna' ? o.orientacion : '', tela: o.tela ?? '', color: o.color ?? '', patas: o.patas ?? '', comuna: o.comuna ?? '' }
        : {},
    )
  }

  const crear = async () => {
    setOcupado(true)
    setError(null)
    try {
      const id = await crearPedidoManual(base?.id ?? null, datos, estacion, dia, motivo)
      alCrear(id)
    } catch (err) {
      setError(mensaje(err))
    } finally {
      setOcupado(false)
    }
  }

  const faltaOriginal = !base && !(datos.numero_original ?? '').trim()
  const puede = !ocupado && motivo.trim() !== '' && !faltaOriginal && (base || (datos.tipo ?? '') !== '')

  return (
    <Dialogo
      titulo="Nuevo pedido manual"
      alCancelar={alCerrar}
      acciones={
        <>
          <Button variant="secondary" onClick={alCerrar}>
            Cancelar
          </Button>
          <Button variant="accent" disabled={!puede} onClick={() => void crear()}>
            {ocupado ? 'Creando...' : 'Crear pedido'}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', maxHeight: '65vh', overflowY: 'auto', paddingRight: 4 }}>
        <p style={{ font: 'var(--type-caption)', color: 'var(--text-muted)' }}>
          Para un mueble devuelto que se arregla y repasa las estaciones. No se escribe nada en Shopify.
        </p>

        {base ? (
          <div data-copiado style={{ padding: 'var(--space-3)', background: 'var(--state-success-soft)', borderRadius: 'var(--radius-sm)' }}>
            <strong className="rh-num">Copia del pedido {base.numero}</strong>
            <div style={{ font: 'var(--type-caption)', color: 'var(--text-body)' }}>{resumen(base)}</div>
            <Button size="sm" variant="ghost" onClick={() => elegir(null)}>
              Escribirlo a mano
            </Button>
          </div>
        ) : (
          <>
            <Input label="Copiar un pedido existente (opcional): busca por N° de pedido" placeholder="Ej: 1501" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
            {busqueda.trim() !== '' && resultados.length > 0 && (
              <div style={{ maxHeight: 150, overflowY: 'auto' }}>
                {resultados.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => elegir(o)}
                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: 'var(--space-2)', border: 0, borderTop: '1px solid var(--border-hairline)', background: 'none', cursor: 'pointer' }}
                  >
                    <span className="rh-num" style={{ font: 'var(--type-body-strong)' }}>{o.numero}</span>
                    <span style={{ display: 'block', font: 'var(--type-caption)', color: 'var(--text-muted)' }}>{resumen(o)}</span>
                  </button>
                ))}
              </div>
            )}
            <Input label="N° del pedido original" placeholder="Ej: 1501" {...campo('numero_original')} />
          </>
        )}

        <Select label="Tipo" value={datos.tipo ?? ''} onChange={(e) => setDatos((d) => ({ ...d, tipo: e.target.value }))} options={[{ value: '', label: base ? 'El mismo' : 'Elige...' }, ...TIPOS]} />
        <Select label="Modelo" value={datos.modelo ?? ''} onChange={(e) => setDatos((d) => ({ ...d, modelo: e.target.value }))} options={[{ value: '', label: base ? 'El mismo' : 'Sin modelo' }, ...MODELOS]} />
        <Input label="Medida (cm)" {...campo('cm')} />
        <Input label="Lado (si es en L)" placeholder="Izquierda o derecha" {...campo('orientacion')} />
        <Input label="Tela" {...campo('tela')} />
        <Input label="Color" {...campo('color')} />
        <Input label="Patas" placeholder="PREDETERMINADAS" {...campo('patas')} />
        <Input label="Comuna" {...campo('comuna')} />
        <Input label={base ? 'Nombre del cliente (vacío = el mismo)' : 'Nombre del cliente'} {...campo('cliente')} />
        <Input label={base ? 'Teléfono (vacío = el mismo)' : 'Teléfono'} {...campo('telefono')} />
        <Input label={base ? 'Dirección completa (vacío = la misma)' : 'Dirección completa'} {...campo('direccion')} />

        <Select label="Parte en la estación" value={estacion} onChange={(e) => setEstacion(e.target.value as Estacion)} options={ESTACIONES.map((e) => ({ value: e, label: ESTACION_LABEL[e] }))} />
        <Input label="Día" type="date" min={hoy} value={dia} onChange={(e) => setDia(e.target.value)} />
        <label style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <span style={{ font: 'var(--type-label)', color: 'var(--text-strong)' }}>Motivo (se ve en las notas del operario)</span>
          <textarea
            aria-label="Motivo del pedido manual"
            value={motivo}
            maxLength={300}
            rows={3}
            onChange={(e) => setMotivo(e.target.value)}
            style={{ font: 'var(--type-body)', padding: 'var(--space-3)', border: '1px solid var(--border-default)', borderRadius: 'var(--radius-sm)', resize: 'vertical' }}
          />
        </label>
        {error && <p role="alert" style={{ font: 'var(--type-body)', color: 'var(--state-danger)' }}>{error}</p>}
      </div>
    </Dialogo>
  )
}
