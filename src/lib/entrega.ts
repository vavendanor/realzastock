import { supabase } from './supabaseClient'

/* Marca un pedido completo como entregado: la función de servidor actualiza primero Shopify
   y solo si Shopify acepta lo cambia en la app. */
export async function marcarEntregado(shopifyOrderId: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('marcar-entregado', { body: { shopify_order_id: shopifyOrderId } })
  if (error) {
    const respuesta = (error as { context?: Response }).context
    const cuerpo = respuesta ? await respuesta.json().catch(() => null) : null
    throw new Error(cuerpo?.error ?? 'No se pudo marcar como entregado. No se cambió nada.')
  }
  if (data?.error) throw new Error(data.error)
}
