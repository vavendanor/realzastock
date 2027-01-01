import { CalendarDays, ClipboardList, Factory, LayoutDashboard, Users, type LucideIcon } from 'lucide-react'
import { rolTieneAcceso } from '../../lib/modulos'
import { esApp } from '../../lib/plataforma'
import type { UserRole } from '../../types'

/* Opción de un menú desplegable. `to` es su ruta; la opción se marca como activa en esa ruta
   y en las que cuelgan de ella (por ejemplo "Pedidos" también en /pedidos/:id). */
export interface NavHijo {
  id: string
  label: string
  to: string
  /* Rutas que, además de `to`, la marcan como activa. */
  activaEn: RegExp
}

export interface NavItem {
  id: string
  label: string
  /* Nombre más corto para la barra inferior del celular, donde las etiquetas
     largas no caben. Si falta, se usa `label`. */
  etiquetaCorta?: string
  icon: LucideIcon
  /* Sin `to` ni `hijos`, el módulo todavía no existe: se muestra inerte para
     conservar la estructura del panel del diseño. */
  to?: string
  /* Roles que pueden entrar. Si falta, lo ve cualquier rol. */
  roles?: UserRole[]
  /* Si tiene, el elemento es un desplegable: ya no es un enlace, abre estas opciones. */
  hijos?: NavHijo[]
  /* Si se muestra en el APK del taller, que tiene solo la estación del operario. */
  enApp?: boolean
}

const NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, to: '/', roles: ['administrador'] },
  { id: 'general', label: 'Vista general', etiquetaCorta: 'General', icon: ClipboardList, to: '/pedidos', roles: ['administrador'] },
  { id: 'planificacion', label: 'Planificación', etiquetaCorta: 'Plan', icon: CalendarDays, to: '/planificacion', roles: ['administrador'] },
  { id: 'estacion', label: 'Mi estación', etiquetaCorta: 'Estación', icon: Factory, to: '/estacion', roles: ['operario'], enApp: true },
  { id: 'usuarios', label: 'Usuarios', icon: Users, to: '/usuarios', roles: ['administrador'] },
]

/* El desplegable (o enlace) está activo si la ruta actual es de alguna de sus opciones. */
export const hijoActivo = (hijo: NavHijo, ruta: string) => hijo.activaEn.test(ruta)
export const itemActivo = (item: NavItem, ruta: string) => (item.hijos ? item.hijos.some((h) => hijoActivo(h, ruta)) : false)

/* `enApp`: true dentro del APK del taller. Ahí solo entran los operarios, a su estación. */
export function navParaRol(rol: UserRole | null, enApp: boolean = esApp()): NavItem[] {
  if (enApp) return rol === 'operario' ? NAV.filter((item) => item.enApp) : []
  if (!rolTieneAcceso(rol)) return []
  return NAV.filter((item) => !item.roles || (rol !== null && item.roles.includes(rol)))
}

/* A dónde mandar a cada rol al entrar. El administrador se queda en "/", donde vive su Dashboard. */
export function rutaInicial(rol: UserRole | null): string | null {
  return rol === 'operario' ? '/estacion' : null
}

/* Dentro del APK solo existe la pantalla de la estación (y el inicio, que redirige a ella). */
export function rutaPermitidaEnApp(ruta: string) {
  return /^\/estacion(\/|$)/.test(ruta)
}

/* Las pantallas de producción del administrador: los cambios de casillas sin guardar se
   comparten entre ellas; al salir de este grupo se avisa. */
export function esRutaDeProduccion(ruta: string) {
  return /^\/pedidos(\/|$)/.test(ruta)
}
