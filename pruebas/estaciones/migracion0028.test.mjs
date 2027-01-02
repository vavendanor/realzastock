/* Migración 0028: Control de calidad, Despacho, plan por estación y pedidos manuales.
   Correr desde la raíz:  node pruebas/estaciones/migracion0028.test.mjs */
import { banco, contador, U } from './banco.mjs'

const t = contador(), { chequeo } = t
const { q, como, orden, leer } = await banco()
const hoy = (await q(`select (now() at time zone 'America/Santiago')::date::text d`))[0].d
const mas = async (n) => (await q(`select ((now() at time zone 'America/Santiago')::date + ${n})::text d`))[0].d
const lista = async (quien) => (await como(quien, `select * from estacion_piezas()`)).r ?? []
const pasar = async (quien, id, letras = ['b', 'i', 'a', 'c']) => {
  for (const l of letras) await como(quien, `select estacion_marcar($1, $2, true)`, [id, l])
  return como(quien, `select estacion_listo($1, false)`, [id])
}

// ---- Flujo completo y "fabricado" recién al salir de Control de calidad
const a = await orden({ shopify_order_id: 'P1', pedido_numero: '9001', numero: '9001-1', comuna: 'PROVIDENCIA' })
const b = await orden({ shopify_order_id: 'P1', pedido_numero: '9001', numero: '9001-2', comuna: 'PROVIDENCIA' })
await q(`insert into ordenes_fabricacion_cliente (orden_id, cliente, telefono, direccion, inf_adicional) values ($1, 'Ana Pérez', '+56 9 1111 2222', 'Av. Siempre Viva 742', 'RUT 11.111.111-1')`, [a])
await como(U.admin, `select planificar_muebles($1, $2)`, [[a, b], hoy])
for (const id of [a, b]) { await pasar(U.corte, id); await pasar(U.costura, id) }
chequeo('Producción ve el mueble', (await lista(U.produccion)).some((x) => x.id === a))
await pasar(U.produccion, a)
let o = await leer(a)
chequeo('al terminar Producción pasa a Control de calidad y sigue por fabricar', o.estacion === 'control_calidad' && o.estado === 'por_fabricar', JSON.stringify(o));
chequeo('Control de calidad lo ve y Producción lo puede deshacer hoy', (await lista(U.calidad)).some((x) => x.id === a) && (await lista(U.produccion)).some((x) => x.id === a && x.terminado))

// ---- Casillas de calidad: Probado, Embalado, Etiquetado
let r = await como(U.calidad, `select estacion_marcar($1, 'c', true)`, [a])
chequeo('Calidad no tiene la casilla C', Boolean(r.e), JSON.stringify(r))
await como(U.calidad, `select estacion_marcar($1, 'b', true)`, [a])
r = await como(U.calidad, `select estacion_listo($1, false)`, [a])
chequeo('listo incompleto avisa qué falta (Embalado, Etiquetado)', /Embalado, Etiquetado/.test(r.e ?? ''), JSON.stringify(r))
r = await como(U.calidad, `select estacion_listo($1, true)`, [a])
o = await leer(a)
chequeo('forzar deja fabricado y queda anotado lo que faltó', !r.e && o.estado === 'fabricado' && o.listo_origen === 'app' && o.estacion === null)
chequeo('se anota lo que faltó', JSON.stringify((await q(`select faltantes from orden_estaciones where orden_id = $1 and estacion = 'control_calidad'`, [a]))[0].faltantes) === '["Embalado","Etiquetado"]')

// ---- Despacho: solo cuando TODO el pedido pasó por calidad
let d = (await como(U.despacho, `select * from despacho_pedidos()`)).r
chequeo('Despacho no ve el pedido mientras falte un mueble', d.length === 0, JSON.stringify(d))
await pasar(U.produccion, b)
await pasar(U.calidad, b, ['b', 'i', 'a'])
d = (await como(U.despacho, `select * from despacho_pedidos()`)).r
chequeo('con todos los muebles por calidad aparece el pedido', d.length === 1 && d[0].pedido_numero === '9001' && d[0].muebles.length === 2)
chequeo('Despacho ve nombre, teléfono y dirección completa', d[0].cliente === 'Ana Pérez' && d[0].telefono === '+56 9 1111 2222' && d[0].direccion === 'Av. Siempre Viva 742', JSON.stringify(d[0]))
chequeo('las notas del pedido llegan sin RUT', !/11\.111/.test(d[0].notas ?? ''))
chequeo('otras estaciones no pueden pedir los datos de despacho', ((await como(U.corte, `select * from despacho_pedidos()`)).r ?? []).length === 0)
chequeo('Despacho no ve piezas de taller ni puede dar listo', (await lista(U.despacho)).length === 0 && Boolean((await como(U.despacho, `select estacion_listo($1, true)`, [a])).e))
chequeo('el administrador también puede ver Despacho', ((await como(U.admin, `select * from despacho_pedidos()`)).r ?? []).length === 1)

// ---- El pedido entregado desaparece de Despacho
await q(`select marcar_entregado_pedido('P1', $1)`, [U.admin])
chequeo('entregado sale de la lista de Despacho', ((await como(U.despacho, `select * from despacho_pedidos()`)).r ?? []).length === 0)

// ---- Retiro en tienda no pasa por Despacho
const rt = await orden({ shopify_order_id: 'P2', pedido_numero: '9002', numero: '9002', comuna: 'RETIRO TIENDA' })
await como(U.admin, `select planificar_muebles($1, $2)`, [[rt], hoy])
await pasar(U.corte, rt); await pasar(U.costura, rt); await pasar(U.produccion, rt); await pasar(U.calidad, rt, ['b', 'i', 'a'])
chequeo('retiro en tienda no aparece en Despacho', ((await como(U.despacho, `select * from despacho_pedidos()`)).r ?? []).length === 0)

// ---- Deshacer
const u = await orden({ numero: 'U1', pedido_numero: 'U1', shopify_order_id: 'PU' })
await como(U.admin, `select planificar_muebles($1, $2)`, [[u], hoy])
await pasar(U.corte, u); await pasar(U.costura, u); await pasar(U.produccion, u); await pasar(U.calidad, u, ['b', 'i', 'a'])
r = await como(U.calidad, `select estacion_deshacer($1, 'se rayó')`, [u])
o = await leer(u)
chequeo('Calidad deshace su listo y vuelve a por fabricar en su estación', !r.e && o.estado === 'por_fabricar' && o.estacion === 'control_calidad', JSON.stringify(r))
await pasar(U.calidad, u, ['b', 'i', 'a'])
r = await como(U.produccion, `select estacion_deshacer($1)`, [u])
chequeo('Producción no puede deshacer si calidad ya terminó', Boolean(r.e))

// ---- Plan por estación
const p = await orden({ numero: 'PL1', pedido_numero: 'PL1', shopify_order_id: 'PPL' })
const d0 = hoy, d1 = await mas(1), d2 = await mas(2), d3 = await mas(3)
await como(U.admin, `select planificar_estacion($1, 'corte', $2)`, [[p], d0])
await como(U.admin, `select planificar_estacion($1, 'costura', $2)`, [[p], d2])
await como(U.admin, `select planificar_estacion($1, 'produccion', $2)`, [[p], d3])
o = await leer(p)
chequeo('el mueble parte en corte hoy', o.estacion === 'corte' && String(o.planificado_para).slice(0, 10) === d0 || o.planificado_para?.toISOString?.().slice(0, 10) === d0, JSON.stringify(o.planificado_para))
await pasar(U.corte, p)
o = await leer(p)
const dia = (x) => (x instanceof Date ? x.toISOString().slice(0, 10) : String(x).slice(0, 10))
chequeo('al pasar a costura toma el día planificado de costura', o.estacion === 'costura' && dia(o.planificado_para) === d2, JSON.stringify(o.planificado_para))
chequeo('costura no lo ve antes de su día', !(await lista(U.costura)).some((x) => x.id === p))
r = await como(U.admin, `select planificar_estacion($1, 'corte', $2)`, [[p], d1])
chequeo('no se puede planificar una estación que el mueble ya pasó', Boolean(r.e))
r = await como(U.corte, `select planificar_estacion($1, 'corte', $2)`, [[p], d1])
chequeo('un operario no puede planificar', Boolean(r.e))
r = await como(U.admin, `select planificar_estacion($1, 'despacho', $2)`, [[p], d1])
chequeo('Despacho no se planifica por mueble', Boolean(r.e))
const sinPlan = await orden({ numero: 'PL2', pedido_numero: 'PL2', shopify_order_id: 'PPL2' })
await como(U.admin, `select planificar_muebles($1, $2)`, [[sinPlan], hoy])
await pasar(U.corte, sinPlan)
chequeo('sin plan en la estación siguiente llega hoy', (await lista(U.costura)).some((x) => x.id === sinPlan))
r = await como(U.admin, `select mover_a_estacion($1, 'despacho')`, [[sinPlan]])
chequeo('no se mueve un mueble a Despacho', Boolean(r.e))
r = await como(U.admin, `select mover_a_estacion($1, 'control_calidad')`, [[sinPlan]])
chequeo('se puede mover a Control de calidad', !r.e && (await leer(sinPlan)).estacion === 'control_calidad')

// ---- Pedidos manuales
const base = await orden({ numero: '1300-1', pedido_numero: '1300', shopify_order_id: 'P13', modelo: 'VALENCIA', cm: '200', comuna: 'ÑUÑOA', region: 'Metropolitana', tela: 'Lino gris' })
await q(`insert into ordenes_fabricacion_cliente (orden_id, cliente, telefono, direccion, inf_adicional) values ($1, 'Luis Rojo', '+56 9 3333 4444', 'Los Olmos 55', 'RUT 9.999.999-9')`, [base])
r = await como(U.admin, `select crear_orden_manual($1, '{"tela":"Lino beige"}'::jsonb, 'costura', $2, 'Devuelto: costura suelta')`, [base, hoy])
chequeo('crear pedido manual copiando uno existente', !r.e && r.r?.[0]?.crear_orden_manual, JSON.stringify(r))
const m = await leer(r.r[0].crear_orden_manual)
chequeo('número -R, origen manual, estación elegida, no toca el original', m.numero === '1300-1-R' && m.origen === 'manual' && m.estacion === 'costura' && m.estado === 'por_fabricar' && (await leer(base)).estado === 'por_fabricar')
chequeo('copia modelo, medida y comuna y aplica los cambios', m.modelo === 'VALENCIA' && m.cm === '200' && m.comuna === 'Ñuñoa' && m.tela === 'Lino beige')
chequeo('id de Shopify propio, para que la sincronización no lo toque', m.shopify_order_id.startsWith('MANUAL-'))
const vis = (await lista(U.costura)).find((x) => x.id === m.id)
chequeo('Costura lo ve con el motivo y sin datos del cliente', Boolean(vis) && /Devolución: Devuelto: costura suelta/.test(vis.notas) && !/Luis|Rojo|9\.999|3333/.test(JSON.stringify(vis)), JSON.stringify(vis))
const r2 = await como(U.admin, `select crear_orden_manual($1, '{}'::jsonb, 'corte', null, 'otra vez')`, [base])
chequeo('un segundo manual del mismo pedido sale -R2', (await leer(r2.r[0].crear_orden_manual)).numero === '1300-1-R2')
const r3 = await como(U.admin, `select crear_orden_manual(null, '{"numero_original":"888","tipo":"SOFÁ","modelo":"OSORNO","cm":"180","comuna":"MAIPÚ"}'::jsonb, 'corte', $1, 'hecho a mano')`, [hoy])
chequeo('crear pedido manual escrito a mano', !r3.e && (await leer(r3.r[0].crear_orden_manual)).numero === '888-R', JSON.stringify(r3))
chequeo('sin motivo no se crea', Boolean((await como(U.admin, `select crear_orden_manual($1, '{}'::jsonb, 'corte', null, '  ')`, [base])).e))
chequeo('un operario no puede crear pedidos manuales', Boolean((await como(U.corte, `select crear_orden_manual($1, '{}'::jsonb, 'corte', null, 'x')`, [base])).e))
chequeo('no puede partir en Despacho', Boolean((await como(U.admin, `select crear_orden_manual($1, '{}'::jsonb, 'despacho', null, 'x')`, [base])).e))

// Un pedido manual completo llega a Despacho con los datos copiados
await pasar(U.costura, m.id); await pasar(U.produccion, m.id); await pasar(U.calidad, m.id, ['b', 'i', 'a'])
d = (await como(U.despacho, `select * from despacho_pedidos()`)).r
const dm = d.find((x) => x.shopify_order_id === m.shopify_order_id)
chequeo('el manual llega a Despacho con los datos del cliente copiados', dm?.cliente === 'Luis Rojo' && dm?.direccion === 'Los Olmos 55' && dm?.telefono === '+56 9 3333 4444', JSON.stringify(dm))
t.fin()
