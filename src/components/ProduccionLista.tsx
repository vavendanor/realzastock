import { Factory, FilterX, SlidersHorizontal } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useEsEscritorio } from '../hooks/useMediaQuery'
import {
  contarOrdenesPorEstado,
  contarOrdenesTotales,
  ESTADO_ORDEN_LABEL,
  fechaLocal,
  FILTROS_ORDENES_VACIOS,
  filtrosActivos,
  formatearFechaPedido,
  LIMITE_ORDENES,
  listarOpcionesFiltro,
  listarOrdenes,
  ORDEN_ORIGENES,
  ORIGEN_LABEL,
  type ConteoEstados,
  type FiltrosOrdenes,
  type OpcionesFiltro,
} from '../lib/ordenes'
import { faltaColorTela, mencionaPatas, preparadoPorShopify, shopifyDesmarco } from '../lib/avisosOrden'
import { paginar, POR_PAGINA_INICIAL } from '../lib/paginar'
import { calcularPlazo, diaDeSemana, sumarDias, hoyEnChile, inicioDelPlazo, semaforoDelPlazo, type Calendario } from '../lib/diasHabiles'
import { ESTACION_LABEL } from '../lib/estaciones'
import { leerCalendario } from '../lib/feriados'
import type { EstadoOrden, OrdenFabricacion } from '../types'
import { BarraPlan } from './BarraPlan'
import { BotonEntregar } from './BotonEntregar'
import { SemanaPlan } from './SemanaPlan'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { Checkbox } from './ui/Checkbox'
import { DataTable, type Column } from './ui/DataTable'
import { EstadoOrdenBadge } from './ui/EstadoOrdenBadge'
import { Input } from './ui/Input'
import { Paginador } from './ui/Paginador'
import { Select } from './ui/Select'

interface Props {
  /* Cada vez que cambia, la pestaña vuelve a pedir sus datos. */
  recargaToken: number
}


/* Lo que quedó "en despacho" de la versión anterior se muestra como fabricado. */
const ESTADOS_GENERALES: EstadoOrden[] = ['por_fabricar', 'fabricado', 'entregado']

type Atajo = { id: string; etiqueta: string; rango: () => [string, string] }

/* Rangos de fecha con la fecha del dispositivo. Son botones opcionales: por
   defecto no hay ningún filtro de fecha. */
const ATAJOS: Atajo[] = [
  {
    id: 'hoy',
    etiqueta: 'Hoy',
    rango: () => {
      const h = fechaLocal(new Date())
      return [h, h]
    },
  },
  {
    id: '7dias',
    etiqueta: 'Últimos 7 días',
    rango: () => {
      const fin = new Date()
      const ini = new Date()
      ini.setDate(ini.getDate() - 6)
      return [fechaLocal(ini), fechaLocal(fin)]
    },
  },
  {
    id: 'mes',
    etiqueta: 'Este mes',
    rango: () => {
      const ahora = new Date()
      return [fechaLocal(new Date(ahora.getFullYear(), ahora.getMonth(), 1)), fechaLocal(new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0))]
    },
  },
]

const mensajeError = (err: unknown, porDefecto: string) => (err instanceof Error ? err.message : porDefecto)

const subtitulo = (o: OrdenFabricacion) =>
  [
    o.tipo,
    o.orientacion && o.orientacion !== 'ninguna' ? `orientación ${o.orientacion}` : null,
    o.patas && o.patas !== 'PREDETERMINADAS' ? `patas ${o.patas.toLowerCase()}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

const chip = (texto: string, tono: 'aviso' | 'neutro') => (
  <span
    style={{
      display: 'inline-block',
      padding: '2px 8px',
      borderRadius: 'var(--radius-pill)',
      font: 'var(--fw-bold) var(--text-body-xs)/1.3 var(--font-sans)',
      background: tono === 'aviso' ? 'var(--state-warning-soft)' : 'var(--arena-300)',
      color: tono === 'aviso' ? 'var(--tinta-700)' : 'var(--text-muted)',
      whiteSpace: 'nowrap',
    }}
  >
    {texto}
  </span>
)

export function ProduccionLista({ recargaToken }: Props) {
  const navigate = useNavigate()
  const esEscritorio = useEsEscritorio()

  const [filtros, setFiltros] = useState<FiltrosOrdenes>(FILTROS_ORDENES_VACIOS)
  /* Al entrar se ven solo los pendientes, sin filtro puesto. Apenas se toca un filtro o un día, se ven todos los estados. */
  const [soloPendientes, setSoloPendientes] = useState(true)
  /* Los entregados se muestran solo de esta semana, salvo que se pidan todos. */
  const [todosEntregados, setTodosEntregados] = useState(false)
  const lunesSemana = sumarDias(hoyEnChile(), -((diaDeSemana(hoyEnChile()) + 6) % 7))
  const [ordenes, setOrdenes] = useState<OrdenFabricacion[]>([])
  const [limitado, setLimitado] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [conteos, setConteos] = useState<ConteoEstados | null>(null)
  /* null = todavía no se sabe. 0 = no se ha importado ninguna orden. */
  const [totalSistema, setTotalSistema] = useState<number | null>(null)
  const [opciones, setOpciones] = useState<OpcionesFiltro>({ comunas: [], modelos: [], telas: [] })
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false)
  const [pagina, setPagina] = useState(1)
  const [porPagina, setPorPagina] = useState<number>(POR_PAGINA_INICIAL)
  /* Para ignorar respuestas viejas si el usuario cambia filtros rápido. */
  const peticion = useRef(0)
  /* Sube cada vez que se planifica o mueve algo, para volver a pedir los datos. */
  const [version, setVersion] = useState(0)

  const fechasInvertidas = Boolean(filtros.desde && filtros.hasta && filtros.desde > filtros.hasta)
  /* Al cambiar un filtro se vuelve a la página 1: la lista nueva puede ser más corta que la página en que se estaba. */
  const cambiarFiltros = (parcial: Partial<FiltrosOrdenes>) => {
    setPagina(1)
    setSoloPendientes(false)
    setFiltros((f) => ({ ...f, ...parcial }))
    /* Al cambiar de filtro se suelta la selección: no se actúa sobre muebles que no se ven. */
    setElegidas(new Map())
  }
  const nFiltros = filtrosActivos(filtros)
  const limpiarFiltros = () => {
    setPagina(1)
    setSoloPendientes(true)
    setFiltros({ ...FILTROS_ORDENES_VACIOS, incluirAdicionales: filtros.incluirAdicionales })
  }

  const cargarLista = useCallback(async () => {
    const numero = ++peticion.current
    if (fechasInvertidas) {
      setOrdenes([])
      setLimitado(false)
      setCargando(false)
      return
    }
    setCargando(true)
    setError(null)
    try {
      const resultado = await listarOrdenes({
        ...(soloPendientes ? { ...filtros, estado: 'por_fabricar' as const } : filtros),
        entregadosDesde: todosEntregados || filtros.busqueda.trim() ? '' : lunesSemana,
      })
      if (numero !== peticion.current) return
      setOrdenes(resultado.ordenes)
      setLimitado(resultado.limitado)
    } catch (err) {
      if (numero === peticion.current) setError(mensajeError(err, 'Error desconocido al cargar las órdenes'))
    } finally {
      if (numero === peticion.current) setCargando(false)
    }
  }, [filtros, soloPendientes, todosEntregados, lunesSemana, fechasInvertidas])

  const incluirAdicionales = filtros.incluirAdicionales
  const cargarResumen = useCallback(async () => {
    try {
      const [porEstado, total, valores] = await Promise.all([
        contarOrdenesPorEstado(incluirAdicionales),
        contarOrdenesTotales(),
        listarOpcionesFiltro(incluirAdicionales),
      ])
      setConteos(porEstado)
      setTotalSistema(total)
      setOpciones(valores)
    } catch (err) {
      setError(mensajeError(err, 'Error desconocido al cargar el resumen'))
    }
  }, [incluirAdicionales])

  useEffect(() => {
    void cargarLista()
  }, [cargarLista, recargaToken, version])

  useEffect(() => {
    void cargarResumen()
  }, [cargarResumen, recargaToken, version])

  const abrir = (o: OrdenFabricacion) => navigate(`/pedidos/${o.id}`)

  /* El paginador corta lo que ya pasó los filtros. Los cambios pendientes no dependen de la página. */
  const pag = paginar(ordenes, pagina, porPagina)
  const visibles = pag.items
  const paginador = (
    <Paginador pagina={pag} porPagina={porPagina} unidad={pag.total === 1 ? 'orden' : 'órdenes'} alCambiarPagina={setPagina} alCambiarPorPagina={(n) => { setPorPagina(n); setPagina(1) }} />
  )
  /* ---------------- Selección y plan ---------------- */
  const [elegidas, setElegidas] = useState<Map<string, OrdenFabricacion>>(new Map())
  const [calendario, setCalendario] = useState<Calendario | null>(null)
  const hoy = hoyEnChile()

  useEffect(() => {
    leerCalendario()
      .then(setCalendario)
      .catch((err) => setError(mensajeError(err, 'No se pudo leer el calendario de feriados')))
  }, [])

  const alternar = (o: OrdenFabricacion) =>
    setElegidas((m) => {
      const n = new Map(m)
      if (!n.delete(o.id)) n.set(o.id, o)
      return n
    })
  const elegirVarias = (lista: OrdenFabricacion[], elegir: boolean) =>
    setElegidas((m) => {
      const n = new Map(m)
      for (const o of lista) {
        if (elegir) n.set(o.id, o)
        else n.delete(o.id)
      }
      return n
    })
  const todasVisibles = visibles.length > 0 && visibles.every((o) => elegidas.has(o.id))
  const alHacer = () => {
    setElegidas(new Map())
    setVersion((v) => v + 1)
  }

  const casillaElegir = (o: OrdenFabricacion, grande: boolean) => (
    <label
      onClick={(e) => e.stopPropagation()}
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: grande ? 44 : 28, minHeight: grande ? 44 : 28, cursor: 'pointer' }}
    >
      <input
        type="checkbox"
        checked={elegidas.has(o.id)}
        aria-label={`Elegir el mueble ${o.numero}`}
        onChange={() => alternar(o)}
        style={{ width: 18, height: 18, accentColor: 'var(--action-accent)', cursor: 'pointer', margin: 0 }}
      />
    </label>
  )

  const plazo = (o: OrdenFabricacion) => {
    if (o.estado !== 'por_fabricar' || !calendario) return null
    const semaforo = semaforoDelPlazo(calcularPlazo(inicioDelPlazo(o), hoy, calendario))
    return (
      <span
        data-plazo={semaforo.color}
        style={{
          display: 'inline-block',
          padding: '2px 8px',
          borderRadius: 'var(--radius-pill)',
          font: 'var(--fw-bold) var(--text-body-xs)/1.3 var(--font-sans)',
          whiteSpace: 'nowrap',
          background: semaforo.color === 'rojo' ? 'var(--state-danger-soft)' : semaforo.color === 'amarillo' ? 'var(--state-warning-soft)' : 'var(--state-success-soft)',
          color: semaforo.color === 'rojo' ? 'var(--state-danger)' : 'var(--tinta-700)',
        }}
      >
        {semaforo.texto}
      </span>
    )
  }

  const enTaller = (o: OrdenFabricacion) => {
    if (o.estado !== 'por_fabricar') return null
    if (!o.planificadoPara || !o.estacion) return <span style={{ font: 'var(--type-caption)', color: 'var(--text-faint)' }}>Sin planificar</span>
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 14px',
          borderRadius: 999,
          background: 'var(--action-accent)',
          color: '#fff',
          fontSize: 16,
          fontWeight: 600,
          lineHeight: 1.2,
          whiteSpace: 'nowrap',
        }}
      >
        <strong>{ESTACION_LABEL[o.estacion]}</strong> · {formatearFechaPedido(o.planificadoPara)}
      </span>
    )
  }

  const entregar = (o: OrdenFabricacion, size: 'sm' | 'touch') => {
    if (o.estado !== 'fabricado' && o.estado !== 'en_despacho') return null
    if (/^RETIRO/i.test(o.comuna ?? '')) return null
    return <BotonEntregar orden={o} size={size} alHecho={alHacer} alFallar={setError} />
  }

  const abrirNumero = (o: OrdenFabricacion) => (
    <button
      type="button"
      onClick={() => abrir(o)}
      aria-label={`Abrir ${o.numero}`}
      className="rh-num"
      style={{ font: 'var(--type-body-strong)', color: 'var(--action-accent)', textDecoration: 'underline', background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
    >
      {o.numero}
    </button>
  )

  /* ---------------- Resumen por estado ---------------- */
  const resumen = (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: esEscritorio ? `repeat(${ESTADOS_GENERALES.length},1fr)` : 'repeat(2,1fr)',
        gap: 'var(--space-3)',
      }}
    >
      {ESTADOS_GENERALES.map((estado) => {
        const activo = filtros.estado === estado
        return (
          <Card
            key={estado}
            role="button"
            tabIndex={0}
            aria-pressed={activo}
            aria-label={`${ESTADO_ORDEN_LABEL[estado]}: ${conteos?.[estado] ?? 0}. Filtrar por este estado`}
            onClick={() => cambiarFiltros({ estado: activo ? 'todos' : estado })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                cambiarFiltros({ estado: activo ? 'todos' : estado })
              }
            }}
            style={{ cursor: 'pointer', outline: activo ? '2px solid var(--action-accent)' : 'none', outlineOffset: -2 }}
          >
            <EstadoOrdenBadge estado={estado} />
            <div
              className="rh-num"
              style={{ font: 'var(--fw-medium) 30px/1 var(--font-display)', color: 'var(--text-strong)', marginTop: 'var(--space-3)' }}
            >
              {conteos ? conteos[estado] : '–'}
            </div>
          </Card>
        )
      })}
    </div>
  )

  /* ---------------- Filtros ---------------- */
  const atajoActivo = (a: Atajo) => {
    const [d, h] = a.rango()
    return filtros.desde === d && filtros.hasta === h
  }
  const tamano = esEscritorio ? 'md' : 'touch'

  const camposFiltro = (
    <>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: esEscritorio ? 'repeat(4, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))',
          gap: 'var(--space-3)',
        }}
      >
        <Input label="Desde" type="date" size={tamano} value={filtros.desde} max={filtros.hasta || undefined} onChange={(e) => cambiarFiltros({ desde: e.target.value })} />
        <Input label="Hasta" type="date" size={tamano} value={filtros.hasta} min={filtros.desde || undefined} onChange={(e) => cambiarFiltros({ hasta: e.target.value })} />
        <Input
          label="Buscar por N° de pedido"
          size={tamano}
          placeholder="Ej: 1501"
          value={filtros.busqueda}
          onChange={(e) => cambiarFiltros({ busqueda: e.target.value })}
        />
        <Select
          label="Estado"
          size={tamano}
          value={filtros.estado}
          onChange={(e) => cambiarFiltros({ estado: e.target.value as FiltrosOrdenes['estado'] })}
          options={[{ value: 'todos', label: 'Todos' }, ...ESTADOS_GENERALES.map((e) => ({ value: e, label: ESTADO_ORDEN_LABEL[e] }))]}
        />
        <Select
          label="Origen"
          size={tamano}
          value={filtros.origen}
          onChange={(e) => cambiarFiltros({ origen: e.target.value as FiltrosOrdenes['origen'] })}
          options={[{ value: 'todos', label: 'Todos' }, ...ORDEN_ORIGENES.map((o) => ({ value: o, label: ORIGEN_LABEL[o] }))]}
        />
        <Select
          label="Comuna"
          size={tamano}
          value={filtros.comuna}
          onChange={(e) => cambiarFiltros({ comuna: e.target.value })}
          options={[{ value: '', label: 'Todas' }, ...opciones.comunas]}
        />
        <Select
          label="Modelo"
          size={tamano}
          value={filtros.modelo}
          onChange={(e) => cambiarFiltros({ modelo: e.target.value })}
          options={[{ value: '', label: 'Todos' }, ...opciones.modelos]}
        />
        <Select
          label="Tela"
          size={tamano}
          value={filtros.tela}
          onChange={(e) => cambiarFiltros({ tela: e.target.value })}
          options={[{ value: '', label: 'Todas' }, ...opciones.telas]}
        />
      </div>

      {fechasInvertidas && (
        <p style={{ font: 'var(--type-caption)', color: 'var(--state-danger)', marginTop: 'var(--space-3)' }}>
          La fecha "Desde" es posterior a "Hasta": no hay nada que mostrar.
        </p>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-3)', marginTop: 'var(--space-4)' }}>
        {ATAJOS.map((a) => (
          <Button
            key={a.id}
            size="sm"
            variant={atajoActivo(a) ? 'primary' : 'secondary'}
            onClick={() => {
              const [desde, hasta] = a.rango()
              cambiarFiltros({ desde, hasta })
            }}
          >
            {a.etiqueta}
          </Button>
        ))}
        <Checkbox
          label="Ver todos los entregados (por defecto, solo los de esta semana)"
          checked={todosEntregados}
          onChange={(e) => {
            setTodosEntregados(e.target.checked)
            setPagina(1)
          }}
        />
        <Checkbox
          label="Mostrar adicionales (patas, cojines…)"
          checked={filtros.incluirAdicionales}
          onChange={(e) => cambiarFiltros({ incluirAdicionales: e.target.checked })}
        />
        <Button
          size="sm"
          variant="ghost"
          iconLeft={<FilterX size={15} />}
          disabled={nFiltros === 0 && soloPendientes}
          onClick={limpiarFiltros}
        >
          Limpiar filtros
        </Button>
      </div>
    </>
  )

  const tarjetaFiltros = esEscritorio ? (
    <Card title="Filtros">
      {camposFiltro}
    </Card>
  ) : (
    <Card padding="var(--space-4)">
      <Button
        variant="secondary"
        fullWidth
        iconLeft={<SlidersHorizontal size={16} />}
        aria-expanded={filtrosAbiertos}
        onClick={() => setFiltrosAbiertos((a) => !a)}
      >
        {nFiltros ? `Filtros (${nFiltros} activos)` : 'Filtros'}
      </Button>
      {filtrosAbiertos && <div style={{ marginTop: 'var(--space-4)' }}>{camposFiltro}</div>}
    </Card>
  )

  /* ---------------- Tabla (escritorio) ---------------- */

  const columnas: Column<OrdenFabricacion>[] = [
    {
      key: 'elegir',
      align: 'center',
      header: (
        <input
          type="checkbox"
          checked={todasVisibles}
          aria-label="Elegir todos los muebles de esta página"
          onChange={() => elegirVarias(visibles, !todasVisibles)}
          style={{ width: 18, height: 18, accentColor: 'var(--action-accent)', cursor: 'pointer', margin: 0, verticalAlign: 'middle' }}
        />
      ),
      render: (o) => casillaElegir(o, false),
    },
    {
      key: 'numero',
      header: 'N° y estado',
      render: (o) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
          {abrirNumero(o)}
          <EstadoOrdenBadge estado={o.estado} />
          {preparadoPorShopify(o) && chip('Preparado en Shopify', 'neutro')}
          {shopifyDesmarco(o) && chip('Shopify ya no lo tiene preparado', 'aviso')}
          {o.esAdicional && chip('Adicional', 'neutro')}
        </div>
      ),
    },
    { key: 'taller', header: 'Estación y día', render: enTaller },
    {
      key: 'mueble',
      header: 'Mueble',
      render: (o) => (
        <div style={{ whiteSpace: 'normal', minWidth: 140, maxWidth: 190 }}>
          <div style={{ font: 'var(--type-body-strong)', color: 'var(--text-strong)' }}>{o.modelo ?? '—'}</div>
          {subtitulo(o) && <div style={{ font: 'var(--type-caption)', color: 'var(--text-muted)' }}>{subtitulo(o)}</div>}
          {mencionaPatas(o) && <div style={{ marginTop: 4 }}>{chip('Patas en la nota', 'aviso')}</div>}
        </div>
      ),
    },
    {
      key: 'medidas',
      header: 'Medida y tela',
      render: (o) => (
        <div style={{ whiteSpace: 'normal', minWidth: 100, maxWidth: 130 }}>
          <div style={{ font: 'var(--type-body-strong)', color: 'var(--text-strong)' }}>{o.cm ?? '—'}</div>
          <div style={{ font: 'var(--type-caption)', color: 'var(--text-muted)' }}>
            {[o.color, o.tela].filter(Boolean).join(' · ') || '—'}
          </div>
          {faltaColorTela(o) && <div style={{ marginTop: 4 }}>{chip(`Falta ${faltaColorTela(o)}`, 'aviso')}</div>}
        </div>
      ),
    },
    {
      key: 'entrega',
      header: 'Comuna y fecha',
      render: (o) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, alignItems: 'flex-start', whiteSpace: 'normal', minWidth: 100, maxWidth: 130 }}>
          <span>{o.comuna ?? '—'}</span>
          <span className="rh-num" style={{ font: 'var(--type-caption)', color: 'var(--text-muted)' }}>
            {formatearFechaPedido(o.fechaPedido)}
          </span>
          {o.comunaRevisar && chip('Revisar comuna', 'aviso')}
        </div>
      ),
    },
    { key: 'plazo', header: 'Plazo', render: plazo },
    { key: 'accion', header: '', render: (o) => entregar(o, 'sm') },
  ]

  /* ---------------- Contenido principal ---------------- */
  const sistemaVacio = totalSistema === 0

  const estadoVacio = (
    <Card>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 'var(--space-3)', padding: 'var(--space-8) var(--space-4)' }}>
        <span
          style={{
            width: 56,
            height: 56,
            borderRadius: '50%',
            display: 'grid',
            placeItems: 'center',
            background: 'var(--arena-200)',
            color: 'var(--nogal-600)',
          }}
        >
          <Factory size={26} />
        </span>
        <h3 style={{ font: 'var(--type-h3)', color: 'var(--text-strong)' }}>Aún no hay órdenes de fabricación</h3>
        <p style={{ font: 'var(--type-body)', color: 'var(--text-muted)', maxWidth: 460 }}>
          Cada mueble de cada pedido de Shopify aparecerá aquí, para planificarlo y seguir su avance por las estaciones. Todavía no se ha importado
          ninguno.
        </p>
      </div>
    </Card>
  )

  const sinResultados = (
    <div style={{ textAlign: 'center', padding: 'var(--space-8) var(--space-4)', color: 'var(--text-muted)', font: 'var(--type-body)' }}>
      {fechasInvertidas ? 'Corrige las fechas para ver órdenes.' : 'Ninguna orden coincide con estos filtros.'}
      {nFiltros > 0 && !fechasInvertidas && (
        <div style={{ marginTop: 'var(--space-3)' }}>
          <Button size="sm" variant="secondary" iconLeft={<FilterX size={15} />} onClick={limpiarFiltros}>
            Limpiar filtros
          </Button>
        </div>
      )}
    </div>
  )

  const avisos = (
    <>
      {error && (
        <Card padding="var(--space-4) var(--space-6)" style={{ borderColor: 'var(--state-danger)' }}>
          <span style={{ font: 'var(--type-body)', color: 'var(--state-danger)' }}>{error}</span>
        </Card>
      )}
      {limitado && (
        <Card padding="var(--space-3) var(--space-5)" tone="sunken">
          <span style={{ font: 'var(--type-caption)', color: 'var(--text-muted)' }}>
            Se muestran las {LIMITE_ORDENES} órdenes más recientes. Acota las fechas o usa los filtros para ver el resto.
          </span>
        </Card>
      )}
    </>
  )

  if (sistemaVacio) {
    return (
      <>
        {avisos}
        {resumen}
        {estadoVacio}
      </>
    )
  }

  const subtituloListado = cargando
    ? 'Cargando...'
    : `${ordenes.length} ${ordenes.length === 1 ? 'orden' : 'órdenes'}${soloPendientes ? ' · solo pendientes (elige un día o un filtro para ver todos los estados)' : ''}`

  return (
    <>
      {avisos}
      {resumen}
      <SemanaPlan
        dia={filtros.planificado}
        version={recargaToken + version}
        alElegir={(planificado) => cambiarFiltros({ planificado })}
      />
      {tarjetaFiltros}
      <BarraPlan
        elegidas={[...elegidas.values()]}
        filtradas={ordenes.length}
        alElegirFiltradas={() => elegirVarias(ordenes, true)}
        alLimpiar={() => setElegidas(new Map())}
        alHacer={alHacer}
      />

      {esEscritorio ? (
        <Card
          padding="0"
          title="Órdenes de fabricación"
          subtitle={subtituloListado}
        >
          {!cargando && ordenes.length === 0 ? (
            sinResultados
          ) : (
            <>
              <DataTable compacta rows={visibles} columns={columnas} emptyLabel="Cargando órdenes..." />
              {paginador}
            </>
          )}
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {cargando && ordenes.length === 0 && (
            <Card>
              <span style={{ font: 'var(--type-body)', color: 'var(--text-muted)' }}>Cargando órdenes...</span>
            </Card>
          )}
          {!cargando && ordenes.length === 0 && <Card>{sinResultados}</Card>}
          {visibles.map((o) => (
            <Card key={o.id} padding="var(--space-4)">
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--space-3)' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                      {abrirNumero(o)}
                      {o.esAdicional && chip('Adicional', 'neutro')}
                    </div>
                    <div style={{ font: 'var(--type-body-strong)', color: 'var(--text-strong)' }}>{o.modelo ?? '—'}</div>
                    {subtitulo(o) && <div style={{ font: 'var(--type-caption)', color: 'var(--text-muted)' }}>{subtitulo(o)}</div>}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <EstadoOrdenBadge estado={o.estado} />
                  </div>
                </div>
                {(preparadoPorShopify(o) || shopifyDesmarco(o)) && (
                  <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginTop: 'var(--space-2)' }}>
                    {preparadoPorShopify(o) && chip('Preparado en Shopify', 'neutro')}
                    {shopifyDesmarco(o) && chip('Shopify ya no lo tiene preparado', 'aviso')}
                  </div>
                )}
                <div style={{ font: 'var(--type-caption)', color: 'var(--text-body)', marginTop: 'var(--space-2)' }}>
                  {[o.cm, o.color, o.tela].filter(Boolean).join(' · ') || '—'}
                </div>
                {(faltaColorTela(o) || mencionaPatas(o)) && (
                  <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginTop: 'var(--space-2)' }}>
                    {faltaColorTela(o) && chip(`Falta ${faltaColorTela(o)}`, 'aviso')}
                    {mencionaPatas(o) && chip('Patas en la nota', 'aviso')}
                  </div>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap', font: 'var(--type-caption)', color: 'var(--text-muted)' }}>
                  <span>
                    {o.comuna ?? '—'} · {formatearFechaPedido(o.fechaPedido)}
                  </span>
                  {o.comunaRevisar && chip('Revisar comuna', 'aviso')}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap', marginTop: 'var(--space-3)' }}>
                {casillaElegir(o, true)}
                {plazo(o)}
                {enTaller(o)}
                {entregar(o, 'touch')}
              </div>
            </Card>
          ))}
          {ordenes.length > 0 && <Card padding="0">{paginador}</Card>}
        </div>
      )}
    </>
  )
}
