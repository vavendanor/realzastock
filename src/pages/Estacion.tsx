import { Shell } from '../components/layout/Shell'
import { Card } from '../components/ui/Card'
import { useAuth } from '../hooks/useAuth'
import { ESTACION_LABEL } from '../lib/estaciones'

/* Pantalla del operario. La lista de muebles de la estación llega en la etapa 2. */
export function EstacionPagina() {
  const { estacion } = useAuth()

  return (
    <Shell eyebrow="TALLER" title={estacion ? ESTACION_LABEL[estacion] : 'Mi estación'}>
      <Card>
        <p data-estacion={estacion ?? ''} style={{ font: 'var(--type-body)', color: 'var(--text-muted)' }}>
          {estacion
            ? 'Aquí verás los muebles de tu estación.'
            : 'Tu cuenta no tiene una estación asignada. Pídele a un administrador que te asigne una.'}
        </p>
      </Card>
    </Shell>
  )
}
