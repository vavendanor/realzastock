# Publicar la versión por estaciones

La web nueva y la base nueva van juntas: la web antigua no reconoce el rol `operario` y la nueva
necesita las columnas de la 0020 y la 0021. Hacerlo fuera del horario del taller.

1. Respaldar la base (Supabase).
2. SQL Editor: `migrations/0020_estaciones_roles.sql` y después `0021_estaciones_flujo.sql`.
3. Desplegar las funciones `crear-usuario`, `sincronizar-shopify` y `marcar-entregado`.
4. Publicar la web (unir la rama a `main`).
5. En Usuarios, asignar una estación a cada operario.
6. En Vista general, indicar en qué estación va cada mueble ya empezado ("Mover ahí").

## Para marcar entregados

- Crear en Shopify un token con `read_orders` y `write_fulfillments`, y guardarlo como secreto
  `SHOPIFY_ENTREGA_TOKEN` en Supabase (nunca en el repositorio ni por chat). `SHOPIFY_SHOP` ya existe.
  El token de la sincronización sigue siendo de solo lectura.
- Probar primero con un pedido de prueba.

## Límites de esta versión

- El retiro en tienda se marca directo en Shopify.
- Lo marcado "entregado" o "retirado" directo en Shopify se refleja al sincronizar, si Shopify
  informa el cambio como una actualización del pedido (probarlo con el pedido de prueba).
- En la planilla del Dashboard, las columnas B, I, A y C quedan en blanco: las marcas ahora son por
  estación y se ven en el detalle de cada mueble.
- Despachos sigue en el código, sin pantalla visible.
