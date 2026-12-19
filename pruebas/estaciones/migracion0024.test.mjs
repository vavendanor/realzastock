/* Migración 0024: datos del operario y avisos de Corte. Correr desde la raíz:  node pruebas/estaciones/migracion0024.test.mjs */
import { banco, contador, U } from './banco.mjs'

const t = contador(), { chequeo } = t
const { q, como, orden } = await banco()
const hoy = (await q(`select (now() at time zone 'America/Santiago')::date::text d`))[0].d
const manana = (await q(`select ((now() at time zone 'America/Santiago')::date + 1)::text d`))[0].d
const lista = async (quien) => (await como(quien, `select * from estacion_piezas()`)).r ?? []

const a = await orden({ modelo: 'FRUTILLAR', cm: '160', region: 'Metropolitana' })
const b = await orden({ modelo: 'FRUTILLAR', cm: '160' })
const c = await orden({ modelo: 'FRUTILLAR', cm: '160' })
const otro = await orden({ modelo: 'FRUTILLAR', cm: '180' })
await q(`insert into ordenes_fabricacion_cliente (orden_id, cliente, inf_adicional, direccion) values ($1, 'Persona Prueba', 'Entregar a Persona Prueba. RUT 12.345.678-5 fono +56 9 1234 5678. Patas altas', 'Calle Falsa 123')`, [a])
await como(U.admin, `select planificar_muebles($1, $2)`, [[a], hoy])
await como(U.admin, `select planificar_muebles($1, $2)`, [[b], manana])

const corte = await lista(U.corte)
const f = corte.find((x) => x.id === a)
chequeo('Corte ve la dirección y la región', f.direccion === 'Calle Falsa 123' && f.region === 'Metropolitana')
chequeo('la nota censura el nombre, el RUT y el teléfono', /\[nombre\]/.test(f.notas) && !/Persona|Prueba|12\.345|1234 5678/.test(f.notas) && /Patas altas/.test(f.notas), f.notas)
chequeo('no recibe el nombre del cliente en ningún campo', !JSON.stringify(f).includes('Persona'))
chequeo('trae fecha de pedido para contar días', Boolean(f.fecha_pedido))
const sim = f.similares.map((s) => s.numero)
const numero = async (id) => (await q(`select numero from ordenes_fabricacion where id = $1`, [id]))[0].numero
chequeo('Corte ve los otros del mismo modelo y medida (otro día y sin planificar)', sim.length === 2 && sim.includes(await numero(b)) && sim.includes(await numero(c)), JSON.stringify(f.similares))
chequeo('no incluye otra medida ni el propio mueble', !sim.includes(await numero(otro)) && !sim.includes(await numero(a)))
await como(U.admin, `select planificar_muebles($1, $2)`, [[c], hoy])
const f2 = (await lista(U.corte)).find((x) => x.id === a)
chequeo('lo que ya está en la lista de hoy no se repite como aviso', f2.similares.length === 1)
await como(U.corte, `select estacion_listo($1, true)`, [c])
chequeo('Costura no recibe avisos de Corte', ((await lista(U.costura)).find((x) => x.id === c)?.similares ?? null) === null)
t.fin()
