/* Migración 0022: devoluciones de operarios (cuándo, quién y motivo opcional).
   Correr desde la raíz:  node pruebas/estaciones/migracion0022.test.mjs */
import { banco, contador, U } from './banco.mjs'

const t = contador(), { chequeo } = t
const { q, como, orden, leer } = await banco()
const hoy = (await q(`select (now() at time zone 'America/Santiago')::date::text d`))[0].d
const negado = (x) => /permission denied|No tienes|no tiene/i.test(x.e ?? '')
const sofa = await orden()
await como(U.admin, `select planificar_muebles($1, $2)`, [[sofa], hoy])
await como(U.corte, `select estacion_listo($1, true)`, [sofa])
chequeo('pasó a Costura', (await leer(sofa)).estacion === 'costura')

let x = await como(U.corte, `select estacion_deshacer($1, $2)`, [sofa, 'Falta una pata'])
chequeo('devolver con motivo funciona', !x.e && (await leer(sofa)).estacion === 'corte', x.e)
let d = await q(`select * from orden_devoluciones where orden_id = $1`, [sofa])
chequeo('queda registrado quién, cuándo y el motivo', d.length === 1 && d[0].motivo === 'Falta una pata' && d[0].usuario_id === U.corte && d[0].estacion === 'corte' && d[0].creado_en)

await como(U.corte, `select estacion_listo($1, true)`, [sofa])
x = await como(U.corte, `select estacion_deshacer($1)`, [sofa])
d = await q(`select motivo from orden_devoluciones where orden_id = $1 order by creado_en`, [sofa])
chequeo('sin motivo también queda registrado', !x.e && d.length === 2 && d[1].motivo === null, x.e)

await como(U.corte, `select estacion_listo($1, true)`, [sofa])
x = await como(U.corte, `select estacion_deshacer($1, $2)`, [sofa, 'x'.repeat(301)])
chequeo('un motivo de más de 300 caracteres se rechaza', Boolean(x.e) && (await leer(sofa)).estacion === 'costura', x.e)

chequeo('el administrador lee las devoluciones', ((await como(U.admin, `select * from orden_devoluciones`)).r ?? []).length === 2)
chequeo('el operario no las lee', ((await como(U.corte, `select * from orden_devoluciones`)).r ?? []).length === 0)
chequeo('el operario no puede escribirlas directo', negado(await como(U.corte, `insert into orden_devoluciones (orden_id, estacion, usuario_id) values ($1, 'corte', $2)`, [sofa, U.corte])))
chequeo('anónimo no puede devolver', negado(await como('anon', `select estacion_deshacer($1)`, [sofa])))
t.fin()
