import type { UserRole } from '../types'

/* La app es de producción: el administrador ve todo y cada operario ve su estación. */
export const ROLES_ACTIVOS: UserRole[] = ['administrador', 'operario']

export const rolTieneAcceso = (rol: UserRole | null): boolean => rol !== null && ROLES_ACTIVOS.includes(rol)
