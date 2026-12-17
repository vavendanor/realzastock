# Publicar la versión por estaciones

La web nueva y la base nueva van juntas: la web antigua no reconoce el rol `operario` y la nueva
necesita las columnas de la 0020 y la 0021. Hacerlo fuera del horario del taller.

1. Respaldar la base (Supabase).
2. SQL Editor: `migrations/0020_estaciones_roles.sql` y después `0021_estaciones_flujo.sql`.
3. Desplegar las funciones `crear-usuario` y `marcar-entregado`.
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
- Si alguien marca "entregado" solo en Shopify, la app todavía no lo lee.
- Si Shopify tiene un mueble como "preparado", la sincronización puede volver a darlo por fabricado
  aunque se haya devuelto a una estación.
- Despachos sigue en el código, sin pantalla visible.
