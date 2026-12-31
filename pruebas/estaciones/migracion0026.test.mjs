/* Migración 0026: solo modelos reales. Correr desde la raíz:  node pruebas/estaciones/migracion0026.test.mjs */
import { banco, contador } from './banco.mjs'

const t = contador(), { chequeo } = t
const { orden, leer, q } = await banco()
const raro = await orden({ tipo: 'POLTRONA', modelo: 'FELPA AQUA' })
const bueno = await orden({ tipo: 'SOFÁ', modelo: 'OSORNO', tela: 'LINO' })
const adicional = await orden({ tipo: 'COJÍN', modelo: 'COJINES COLOR CRUDO' })
await q(`update ordenes_fabricacion set es_adicional = true where id = $1`, [adicional])
await q(`update ordenes_fabricacion set modelo = modelo where id = $1`, [adicional])
let f = await leer(raro)
chequeo('"FELPA AQUA" pasa a tela y el modelo queda vacío', f.modelo === null && f.tela === 'FELPA AQUA')
f = await leer(bueno)
chequeo('un modelo real no cambia', f.modelo === 'OSORNO' && f.tela === 'LINO')
chequeo('los adicionales no se tocan', (await leer(adicional)).modelo === 'COJINES COLOR CRUDO')
t.fin()
