/* Migración 0023: quién marcó cada letra y quién dio listo.
   Correr desde la raíz:  node pruebas/estaciones/migracion0023.test.mjs */
import { banco, contador, U } from './banco.mjs'

const t = contador(), { chequeo } = t
const { q, como, orden } = await banco()
const hoy = (await q(`select (now() at time zone 'America/Santiago')::date::text d`))[0].d
const sofa = await orden()
await como(U.admin, `select planificar_muebles($1, $2)`, [[sofa], hoy])
await como(U.corte, `select estacion_marcar($1, 'b', true)`, [sofa])
await como(U.corte, `select estacion_marcar($1, 'a', true)`, [sofa])
const fila = async (est) => (await q(`select * from orden_estaciones where orden_id = $1 and estacion = $2`, [sofa, est]))[0]
let f = await fila('corte')
chequeo('queda quién marcó B y A', f.b_por === U.corte && f.a_por === U.corte && f.i_por === null && f.c_por === null)
await como(U.corte, `select estacion_marcar($1, 'b', false)`, [sofa])
f = await fila('corte')
chequeo('al desmarcar B se borra quién', f.b === false && f.b_por === null && f.a_por === U.corte)
await como(U.corte, `select estacion_listo($1, true)`, [sofa])
f = await fila('corte')
chequeo('queda quién dio listo y el A sigue con su autor', f.listo_por === U.corte && f.a_por === U.corte)
t.fin()
