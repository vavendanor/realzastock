import { MapPin, Phone, RotateCw, User } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { BotonEntregar } from '../components/BotonEntregar'
import { Shell } from '../components/layout/Shell'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { listarPedidosDespacho, type PedidoDespacho } from '../lib/taller'

const REFRESCO_MS = 30000

const lado = (o: string | null) => (o && o !== 'ninguna' ? o : null)

const etiqueta = (texto: string) => (
  <div style={{ font: 'var(--fw-bold) 11px/1.2 var(--font-sans)', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{texto}</div>
)

/* Pantalla de la estación Despacho (pensada para el celular): los pedidos que ya pasaron por Control de calidad,
   con los datos del cliente para despachar, y el botón verde Entregado. Es la única estación, además del
   administrador, que ve los datos personales del cliente. */
export function DespachoVista() {
  const [pedidos, setPedidos] = useState<PedidoDespacho[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    try {
      setPedidos(await listarPedidosDespacho())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la lista. Revisa la conexión.')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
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
  }, [cargar])

  return (
    <Shell
      eyebrow="TALLER"
      title="Despacho"
      actions={
        <Button variant="secondary" aria-label="Actualizar la lista" iconLeft={<RotateCw size={16} />} onClick={() => void cargar()}>
          {''}
        </Button>
      }
    >
      {error && (
        <Card padding="var(--space-4)" style={{ borderColor: 'var(--state-danger)' }}>
          <span role="alert" style={{ font: 'var(--type-body)', color: 'var(--state-danger)' }}>{error}</span>
        </Card>
      )}

      {!cargando && pedidos.length === 0 && (
        <Card>
          <p data-sin-pendientes style={{ font: 'var(--type-body)', color: 'var(--text-muted)' }}>
            No hay pedidos listos para despachar. Aparecen cuando todos sus muebles pasan por Control de calidad.
          </p>
        </Card>
      )}

      {pedidos.map((p) => {
        const direccion = [p.direccion, p.comuna, p.region].filter(Boolean).join(', ')
        return (
          <Card key={p.shopify_order_id} padding="var(--space-4)">
            <div data-pedido={p.pedido_numero} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <span className="rh-num" style={{ font: 'var(--fw-bold) 16px/1 var(--font-sans)', color: 'var(--text-muted)' }}>Pedido {p.pedido_numero}</span>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', padding: 'var(--space-3)', background: 'var(--arena-100)', borderRadius: 'var(--radius-sm)' }}>
                <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
                  <User size={18} style={{ flex: 'none', marginTop: 2, color: 'var(--text-muted)' }} />
                  <div style={{ minWidth: 0 }}>
                    {etiqueta('Nombre')}
                    <div style={{ font: 'var(--fw-bold) 20px/1.25 var(--font-sans)', color: 'var(--text-strong)', overflowWrap: 'anywhere' }}>{p.cliente ?? 'Sin nombre'}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
                  <Phone size={18} style={{ flex: 'none', marginTop: 2, color: 'var(--text-muted)' }} />
                  <div style={{ minWidth: 0 }}>
                    {etiqueta('Teléfono')}
                    {p.telefono ? (
                      <a href={`tel:${p.telefono.replace(/[^\d+]/g, '')}`} style={{ font: 'var(--fw-bold) 18px/1.25 var(--font-sans)', color: 'var(--text-strong)' }}>
                        {p.telefono}
                      </a>
                    ) : (
                      <div style={{ font: 'var(--type-body)', color: 'var(--text-muted)' }}>Sin teléfono</div>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
                  <MapPin size={18} style={{ flex: 'none', marginTop: 2, color: 'var(--text-muted)' }} />
                  <div style={{ minWidth: 0 }}>
                    {etiqueta('Dirección')}
                    <div style={{ font: 'var(--fw-bold) 18px/1.3 var(--font-sans)', color: 'var(--text-strong)', overflowWrap: 'anywhere' }}>{direccion || 'Sin dirección'}</div>
                  </div>
                </div>
              </div>

              <div>
                {etiqueta(p.muebles.length === 1 ? 'Mueble' : `${p.muebles.length} muebles`)}
                {p.muebles.map((m) => (
                  <div key={m.numero} style={{ font: 'var(--type-body)', color: 'var(--text-body)', padding: '2px 0' }}>
                    <span className="rh-num" style={{ font: 'var(--type-body-strong)', color: 'var(--text-strong)' }}>{m.numero}</span>
                    {' · '}
                    {[m.tipo, m.modelo, m.cm, lado(m.orientacion), m.tela].filter(Boolean).join(' ')}
                  </div>
                ))}
              </div>

              {p.notas && (
                <div style={{ padding: 'var(--space-3)', background: 'var(--state-warning-soft)', borderRadius: 'var(--radius-sm)', font: 'var(--type-body)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {etiqueta('Notas')}
                  {p.notas}
                </div>
              )}

              <BotonEntregar size="touch" fullWidth orden={{ pedidoNumero: p.pedido_numero, shopifyOrderId: p.shopify_order_id }} alHecho={() => void cargar()} alFallar={setError} />
            </div>
          </Card>
        )
      })}
    </Shell>
  )
}
