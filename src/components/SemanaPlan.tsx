import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { diaDeSemana, hoyEnChile, sumarDias } from '../lib/diasHabiles'
import { contarPlanificados } from '../lib/ordenes'
import { Button } from './ui/Button'
import { Card } from './ui/Card'

interface Props {
  /* Día por el que está filtrada la lista, o vacío. */
  dia: string
  version: number
  alElegir: (dia: string) => void
}

const NOMBRES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

/* La semana de trabajo: cuántos muebles hay planificados cada día. Tocar un día filtra la lista. */
export function SemanaPlan({ dia, version, alElegir }: Props) {
  const hoy = hoyEnChile()
  const [semanas, setSemanas] = useState(0)
  const lunes = sumarDias(hoy, -((diaDeSemana(hoy) + 6) % 7) + semanas * 7)
  const dias = NOMBRES.map((nombre, i) => ({ nombre, fecha: sumarDias(lunes, i) }))
  const [conteo, setConteo] = useState<Record<string, number>>({})

  useEffect(() => {
    let vigente = true
    contarPlanificados(lunes, sumarDias(lunes, 5))
      .then((c) => vigente && setConteo(c))
      .catch(() => vigente && setConteo({}))
    return () => {
      vigente = false
    }
  }, [lunes, version])

  return (
    <Card
      title="Semana"
      actions={
        <>
          <Button size="sm" variant="ghost" aria-label="Semana anterior" onClick={() => setSemanas((n) => n - 1)}>
            <ChevronLeft size={16} />
          </Button>
          <Button size="sm" variant="ghost" aria-label="Semana siguiente" onClick={() => setSemanas((n) => n + 1)}>
            <ChevronRight size={16} />
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(88px, 1fr))', gap: 'var(--space-2)' }}>
        {dias.map((d) => {
          const activo = dia === d.fecha
          return (
            <button
              key={d.fecha}
              type="button"
              data-dia={d.fecha}
              aria-pressed={activo}
              onClick={() => alElegir(activo ? '' : d.fecha)}
              style={{
                padding: 'var(--space-3)',
                borderRadius: 'var(--radius-sm)',
                border: `2px solid ${activo ? 'var(--action-accent)' : d.fecha === hoy ? 'var(--border-strong)' : 'var(--border-hairline)'}`,
                background: d.fecha < hoy ? 'var(--arena-200)' : 'var(--state-success-soft)',
                cursor: 'pointer',
                font: 'var(--type-caption)',
                color: d.fecha < hoy ? 'var(--text-faint)' : 'var(--text-body)',
              }}
            >
              {d.nombre} {d.fecha.slice(8)}-{d.fecha.slice(5, 7)}
              <span className="rh-num" style={{ display: 'block', font: 'var(--type-h3)', color: 'var(--text-strong)' }}>
                {conteo[d.fecha] ?? 0}
              </span>
            </button>
          )
        })}
      </div>
    </Card>
  )
}
