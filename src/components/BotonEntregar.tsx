import { PackageCheck } from 'lucide-react'
import { useState } from 'react'
import { marcarEntregado } from '../lib/entrega'
import type { OrdenFabricacion } from '../types'
import { Button } from './ui/Button'
import { Dialogo } from './ui/Dialogo'

interface Props {
  orden: Pick<OrdenFabricacion, 'pedidoNumero' | 'shopifyOrderId'>
  /* Se llama después de marcar el pedido, para volver a pedir la lista. */
  alHecho: () => void
  alFallar: (mensaje: string) => void
  size?: 'sm' | 'md' | 'touch'
  fullWidth?: boolean
}

/* "Entregado" directo desde la lista. La función de servidor revisa que todos los muebles del
   pedido estén fabricados y actualiza primero Shopify; si algo falla, no cambia nada. */
export function BotonEntregar({ orden, alHecho, alFallar, size = 'sm', fullWidth = false }: Props) {
  const [pregunta, setPregunta] = useState(false)
  const [ocupado, setOcupado] = useState(false)

  const entregar = async () => {
    setPregunta(false)
    setOcupado(true)
    try {
      await marcarEntregado(orden.shopifyOrderId)
      alHecho()
    } catch (err) {
      alFallar(err instanceof Error ? err.message : 'No se pudo marcar como entregado. No se cambió nada.')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <>
      <Button size={size} fullWidth={fullWidth} variant="success" disabled={ocupado} iconLeft={<PackageCheck size={15} />} onClick={() => setPregunta(true)}>
        {ocupado ? 'Actualizando...' : 'Entregado'}
      </Button>
      {pregunta && (
        <Dialogo
          titulo="¿Marcar el pedido como entregado?"
          alCancelar={() => setPregunta(false)}
          acciones={
            <>
              <Button variant="secondary" data-inicial onClick={() => setPregunta(false)}>
                Cancelar
              </Button>
              <Button variant="success" onClick={() => void entregar()}>
                Sí, marcar entregado
              </Button>
            </>
          }
        >
          El pedido {orden.pedidoNumero} quedará como{' '}
          {orden.shopifyOrderId.startsWith('MANUAL-') ? (
            <strong>entregado</strong>
          ) : (
            <>
              <strong>entregado en Shopify</strong>
            </>
          )}
          , con todos sus muebles.{orden.shopifyOrderId.startsWith('MANUAL-') ? ' Es un pedido manual: no se cambia nada en Shopify.' : ' Shopify puede avisar al cliente.'}
        </Dialogo>
      )}
    </>
  )
}
