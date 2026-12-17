/* Menú y rutas por rol, web y APK del taller (lógica pura). Correr desde la raíz:
   node --import ./pruebas/registrar-ts.mjs pruebas/app/navegacionApp.test.mjs */
import { readFileSync } from 'node:fs'
import * as N from '../../src/components/layout/navegacion.ts'
import * as P from '../../src/lib/plataforma.ts'

let ok = 0, fallas = 0
const chequeo = (nombre, cond, detalle = '') => { if (cond) ok++; else { fallas++; console.log(`  FALLA ${nombre} ${detalle}`) } }
const etiquetas = (rol, enApp) => N.navParaRol(rol, enApp).map((i) => i.label).join('|')

console.log('== Web')
chequeo('administrador: Dashboard, Vista general y Usuarios', etiquetas('administrador', false) === 'Dashboard|Vista general|Usuarios', etiquetas('administrador', false))
chequeo('operario: solo su estación', etiquetas('operario', false) === 'Mi estación', etiquetas('operario', false))
chequeo('sin rol: sin menú', N.navParaRol(null, false).length === 0)
chequeo('el operario entra a /estacion', N.rutaInicial('operario') === '/estacion')
chequeo('el administrador se queda en el Dashboard', N.rutaInicial('administrador') === null)

console.log('== APK')
chequeo('operario: solo su estación', etiquetas('operario', true) === 'Mi estación')
for (const rol of ['administrador', null]) chequeo(`${rol}: el menú del APK está vacío`, N.navParaRol(rol, true).length === 0)
chequeo('/estacion está permitida', N.rutaPermitidaEnApp('/estacion'))
for (const r of ['/', '/usuarios', '/pedidos', '/pedidos/abc', '/despachos', '/estacionx']) chequeo(`${r} no está permitida`, !N.rutaPermitidaEnApp(r))
chequeo('los cambios sin guardar se avisan al salir de la vista general', N.esRutaDeProduccion('/pedidos/abc') && !N.esRutaDeProduccion('/usuarios'))

console.log('== Detección del APK')
chequeo('esApp() es false en Node', P.esApp() === false)
chequeo('el sufijo coincide con capacitor.config.ts', readFileSync('capacitor.config.ts', 'utf8').includes(`'${P.SUFIJO_USER_AGENT_APP}'`))

console.log(`\n${ok} comprobaciones OK, ${fallas} fallas`)
process.exit(fallas ? 1 : 0)
