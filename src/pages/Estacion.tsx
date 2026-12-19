import { Check, MapPin, RotateCw, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Shell } from '../components/layout/Shell'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Dialogo } from '../components/ui/Dialogo'
import { useAuth } from '../hooks/useAuth'
import { calcularPlazo, crearCalendario, hoyEnChile, inicioDelPlazo, type Calendario } from '../lib/diasHabiles'
import { ESTACION_LABEL } from '../lib/estaciones'
import { leerCalendario } from '../lib/feriados'
import { formatearFechaPedido } from '../lib/ordenes'
import { darListo, deshacerListo, LETRAS, letrasFaltantes, listarPiezasDeEstacion, marcarLetra, type Letra, type PiezaEstacion } from '../lib/taller'

/* Cada cuánto se vuelve a pedir la lista, para que aparezca lo que entrega la estación anterior. */
const REFRESCO_MS = 20000

const mensaje = (err: unknown, porDefecto: string) => (err instanceof Error ? err.message : porDefecto)

const lado = (p: PiezaEstacion) => (p.orientacion && p.orientacion !== 'ninguna' ? p.orientacion : null)

/* Un dato grande y claro: etiqueta chica arriba, valor abajo. */
const dato = (nombre: string, valor: string | null, ancho = false) =>
  valor ? (
    <div style={{ minWidth: 0, gridColumn: ancho ? '1 / -1' : undefined }}>
      <div style={{ font: 'var(--fw-bold) 11px/1.2 var(--font-sans)', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{nombre}</div>
      <div style={{ font: 'var(--fw-bold) 18px/1.25 var(--font-sans)', color: 'var(--text-strong)', overflowWrap: 'anywhere' }}>{valor}</div>
    </div>
  ) : null

/* Días hábiles desde el pedido, en una sola etiqueta corta (hoy cuenta). */
const plazoPieza = (p: PiezaEstacion, calendario: Calendario) => {
  if (!p.fecha_pedido) return null
  const plazo = calcularPlazo(inicioDelPlazo({ fechaPedido: p.fecha_pedido, plazoDesde: p.plazo_desde }), hoyEnChile(), calendario)
  const tarde = plazo.retraso > 0
  const aviso = !tarde && plazo.faltantes <= 3
  return (
    <span
      style={{
        padding: '4px 12px',
        borderRadius: 'var(--radius-pill)',
        font: 'var(--fw-bold) 14px/1.3 var(--font-sans)',
        whiteSpace: 'nowrap',
        background: tarde ? 'var(--state-danger-soft)' : aviso ? 'var(--state-warning-soft)' : 'var(--state-success-soft)',
        color: tarde ? 'var(--state-danger)' : 'var(--tinta-700)',
      }}
    >
      {tarde ? `Atraso ${plazo.retraso} d` : `Día ${plazo.transcurridos}/${plazo.transcurridos + plazo.faltantes}`}
    </span>
  )
}

const etiqueta = (texto: string, tono: 'peligro' | 'neutro') => (
  <span
    style={{
      padding: '2px 10px',
      borderRadius: 'var(--radius-pill)',
      font: 'var(--fw-bold) var(--text-body-xs)/1.4 var(--font-sans)',
      background: tono === 'peligro' ? 'var(--state-danger-soft)' : 'var(--arena-300)',
      color: tono === 'peligro' ? 'var(--state-danger)' : 'var(--text-muted)',
      whiteSpace: 'nowrap',
    }}
  >
    {texto}
  </span>
)

/* Pantalla del operario, pensada para el celular: solo los muebles de su estación. */
export function EstacionPagina() {
  const { estacion } = useAuth()
  const [piezas, setPiezas] = useState<PiezaEstacion[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [porConfirmar, setPorConfirmar] = useState<PiezaEstacion | null>(null)
  const [ocupada, setOcupada] = useState<string | null>(null)
  const [devolviendo, setDevolviendo] = useState<PiezaEstacion | null>(null)
  const [motivo, setMotivo] = useState('')
  const [calendario, setCalendario] = useState<Calendario>(() => crearCalendario([]))
  /* Mientras hay un cambio en vuelo no se pisa la pantalla con una lista antigua. */
  const enVuelo = useRef(0)

  const cargar = useCallback(async () => {
    try {
      const lista = await listarPiezasDeEstacion()
      if (enVuelo.current === 0) {
        setPiezas(lista)
        setError(null)
      }
    } catch (err) {
      setError(mensaje(err, 'No se pudo cargar tu lista. Revisa la conexión.'))
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    leerCalendario().then(setCalendario).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!estacion) return
    const actualizar = () => {
      if (document.visibilityState === 'visible') void cargar()
    }
    void cargar()
    const reloj = window.setInterval(actualizar, REFRESCO_MS)
    document.addEventListener('visibilitychange', actualizar)
    return () => {
      window.clearInterval(reloj)
      document.removeEventListener('visibilitychange', actualizar)
    }
  }, [estacion, cargar])

  const cambiar = async (accion: () => Promise<void>, porDefecto: string) => {
    enVuelo.current++
    let fallo: string | null = null
    try {
      await accion()
    } catch (err) {
      fallo = mensaje(err, porDefecto)
    }
    enVuelo.current--
    await cargar()
    if (fallo) setError(fallo)
  }

  const marcar = (p: PiezaEstacion, letra: Letra) => {
    const valor = !p[letra]
    setPiezas((lista) => lista.map((x) => (x.id === p.id ? { ...x, [letra]: valor } : x)))
    void cambiar(() => marcarLetra(p.id, letra, valor), 'No se pudo guardar la marca.')
  }

  const terminar = async (p: PiezaEstacion, confirmado: boolean) => {
    setPorConfirmar(null)
    setOcupada(p.id)
    await cambiar(() => darListo(p.id, confirmado), 'No se pudo marcar como listo.')
    setOcupada(null)
  }

  const pulsarListo = (p: PiezaEstacion) => (letrasFaltantes(p).length ? setPorConfirmar(p) : void terminar(p, false))

  const deshacer = async (p: PiezaEstacion, razon: string) => {
    setDevolviendo(null)
    setMotivo('')
    setOcupada(p.id)
    await cambiar(() => deshacerListo(p.id, razon), 'No se pudo deshacer.')
    setOcupada(null)
  }

  const pendientes = piezas.filter((p) => !p.terminado)
  const terminadas = piezas.filter((p) => p.terminado)

  return (
    <Shell
      eyebrow="TALLER"
      title={estacion ? ESTACION_LABEL[estacion] : 'Mi estación'}
      actions={
        estacion ? (
          <Button variant="secondary" aria-label="Actualizar la lista" iconLeft={<RotateCw size={16} />} onClick={() => void cargar()}>
            {''}
          </Button>
        ) : null
      }
    >
      {!estacion && (
        <Card>
          <p data-sin-estacion style={{ font: 'var(--type-body)', color: 'var(--text-muted)' }}>
            Tu cuenta no tiene una estación asignada. Pídele a un administrador que te asigne una.
          </p>
        </Card>
      )}

      {error && (
        <Card padding="var(--space-4)" style={{ borderColor: 'var(--state-danger)' }}>
          <span role="alert" style={{ font: 'var(--type-body)', color: 'var(--state-danger)' }}>{error}</span>
        </Card>
      )}

      {estacion && !cargando && pendientes.length === 0 && (
        <Card>
          <p data-sin-pendientes style={{ font: 'var(--type-body)', color: 'var(--text-muted)' }}>No tienes muebles pendientes en tu estación.</p>
        </Card>
      )}

      {pendientes.map((p) => (
        <Card key={p.id} padding="var(--space-4)">
          <div data-pieza={p.numero} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--space-3)', alignItems: 'center' }}>
              <span className="rh-num" style={{ font: 'var(--fw-bold) 16px/1 var(--font-sans)', color: 'var(--text-muted)' }}>Pedido {p.numero}</span>
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {p.atrasado && etiqueta('De días anteriores', 'peligro')}
                {plazoPieza(p, calendario)}
              </span>
            </div>
            <div style={{ font: 'var(--fw-bold) 24px/1.15 var(--font-display)', color: 'var(--text-strong)' }}>{[p.tipo, p.modelo].filter(Boolean).join(' ') || '—'}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--space-3)' }}>
              {dato('Medida', p.cm)}
              {dato('Lado', lado(p))}
              {estacion !== 'corte' && dato('Tela', [p.tela, p.color].filter(Boolean).join(' ') || null)}
              {dato('Patas', p.patas, true)}
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start', padding: 'var(--space-3)', background: 'var(--arena-100)', borderRadius: 'var(--radius-sm)' }}>
              <MapPin size={18} style={{ flex: 'none', marginTop: 2, color: 'var(--text-muted)' }} />
              <div style={{ font: 'var(--type-body)', color: 'var(--text-body)', overflowWrap: 'anywhere' }}>
                {p.direccion && <div style={{ font: 'var(--fw-bold) 16px/1.3 var(--font-sans)', color: 'var(--text-strong)' }}>{p.direccion}</div>}
                <div>{[p.comuna, p.region].filter(Boolean).join(', ') || '—'}</div>
              </div>
            </div>
            {p.notas && (
              <div style={{ padding: 'var(--space-3)', background: 'var(--state-warning-soft)', borderRadius: 'var(--radius-sm)', font: 'var(--type-body)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                <strong style={{ display: 'block', font: 'var(--fw-bold) 11px/1.2 var(--font-sans)', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 2 }}>Notas</strong>
                {p.notas}
              </div>
            )}
            {p.similares && p.similares.length > 0 && (
              <div data-similares style={{ padding: 'var(--space-3)', background: 'var(--action-accent)', color: '#fff', borderRadius: 'var(--radius-sm)' }}>
                <div style={{ font: 'var(--fw-bold) 16px/1.3 var(--font-sans)' }}>
                  Hay {p.similares.length} más {p.similares.length === 1 ? 'igual' : 'iguales'} para cortar
                </div>
                <div style={{ font: 'var(--type-caption)', opacity: 0.95, marginBottom: 'var(--space-2)' }}>
                  {p.modelo} {p.cm}: pasan por Corte otro día o aún sin fecha
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {p.similares.map((s) => (
                    <span key={s.numero} className="rh-num" style={{ padding: '3px 10px', borderRadius: 999, background: 'rgba(255,255,255,.2)', font: 'var(--fw-bold) 14px/1.3 var(--font-sans)' }}>
                      {s.numero}
                      <span style={{ fontWeight: 400 }}> · {s.dia ? formatearFechaPedido(s.dia) : 'sin fecha'}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 'var(--space-2)' }}>
              {LETRAS.map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={p[l]}
                  aria-label={`${l.toUpperCase()} del pedido ${p.numero}`}
                  disabled={ocupada === p.id}
                  onClick={() => marcar(p, l)}
                  style={{
                    height: 56,
                    borderRadius: 'var(--radius-sm)',
                    border: `2px solid ${p[l] ? 'var(--state-success)' : 'var(--border-default)'}`,
                    background: p[l] ? 'var(--state-success-soft)' : 'var(--surface-card)',
                    font: 'var(--fw-bold) var(--text-body-lg)/1 var(--font-sans)',
                    color: 'var(--text-strong)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                  }}
                >
                  {l.toUpperCase()}
                  {p[l] && <Check size={16} />}
                </button>
              ))}
            </div>
            <Button size="touch" variant="accent" fullWidth disabled={ocupada === p.id} iconLeft={<Check size={18} />} onClick={() => pulsarListo(p)}>
              Listo
            </Button>
          </div>
        </Card>
      ))}

      {terminadas.length > 0 && (
        <Card padding="var(--space-4)" title="Terminados hoy" subtitle="Puedes devolverlos mientras la estación siguiente no haya empezado">
          {terminadas.map((p, i) => (
            <div
              key={p.id}
              data-terminada={p.numero}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', padding: 'var(--space-3) 0', borderTop: i ? '1px solid var(--border-hairline)' : 'none' }}
            >
              <span style={{ font: 'var(--type-body)', color: 'var(--text-strong)', minWidth: 0 }}>
                {p.numero} · {p.modelo ?? '—'}
              </span>
              <Button size="md" variant="secondary" disabled={ocupada === p.id} iconLeft={<Undo2 size={15} />} onClick={() => setDevolviendo(p)}>
                Devolver
              </Button>
            </div>
          ))}
        </Card>
      )}

      {devolviendo && (
        <Dialogo
          titulo="Devolver el mueble"
          alCancelar={() => {
            setDevolviendo(null)
            setMotivo('')
          }}
          acciones={
            <>
              <Button
                size="touch"
                variant="secondary"
                onClick={() => {
                  setDevolviendo(null)
                  setMotivo('')
                }}
              >
                Cancelar
              </Button>
              <Button size="touch" variant="accent" data-inicial onClick={() => void deshacer(devolviendo, motivo)}>
                Sí, devolver
              </Button>
            </>
          }
        >
          <p>
            El pedido {devolviendo.numero} vuelve a tu lista. Queda anotado que lo devolviste.
          </p>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
            <span style={{ font: 'var(--type-label)', color: 'var(--text-strong)' }}>¿Por qué lo devuelves? (opcional)</span>
            <textarea
              aria-label="Motivo de la devolución"
              value={motivo}
              maxLength={300}
              rows={3}
              onChange={(e) => setMotivo(e.target.value)}
              style={{ font: 'var(--type-body)', padding: 'var(--space-3)', border: '1px solid var(--border-default)', borderRadius: 'var(--radius-sm)', resize: 'vertical' }}
            />
          </label>
        </Dialogo>
      )}

      {porConfirmar && (
        <Dialogo
          titulo="Faltan letras por marcar"
          alCancelar={() => setPorConfirmar(null)}
          acciones={
            <>
              <Button size="touch" variant="secondary" data-inicial onClick={() => setPorConfirmar(null)}>
                Volver
              </Button>
              <Button size="touch" variant="accent" onClick={() => void terminar(porConfirmar, true)}>
                Sí, dar listo
              </Button>
            </>
          }
        >
          Te falta marcar <strong>{letrasFaltantes(porConfirmar).join(', ')}</strong> del pedido {porConfirmar.numero}. ¿Seguro que quieres ponerlo listo?
        </Dialogo>
      )}
    </Shell>
  )
}
