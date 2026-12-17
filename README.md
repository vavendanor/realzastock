# Realza Hogar - Sistema de Gestión

Aplicación web y app Android para controlar la producción de **Realza Hogar**, tienda de sofás con venta online (Shopify) y showroom en Santiago Centro, Chile.

- **Administrador**: Dashboard, Vista general de los pedidos de Shopify y usuarios.
- **Operario**: su estación del taller (Corte, Costura o Producción), desde el navegador o la app Android.

## Stack

- **Frontend**: React + Vite + TypeScript
- **PWA**: vite-plugin-pwa (instalable, service worker)
- **Estilos**: Tailwind CSS
- **Backend**: Supabase (PostgreSQL, Auth, Storage, Edge Functions)
- **Deploy**: Vercel

## Roles de usuario

- Administrador
- Operario (con una estación asignada)

## Estructura del proyecto

```
src/
  components/   componentes de UI reutilizables
  pages/        vistas/rutas de la aplicación
  lib/          utilidades, clientes de servicios (ej. Supabase, futuro)
  types/        tipos e interfaces de TypeScript compartidos
  hooks/        hooks de React personalizados
public/         estáticos e iconos de la PWA
```

## Requisitos

- Node.js 20+ y npm

## Cómo correr el proyecto

```bash
npm install
npm run dev
```

Otros comandos disponibles:

```bash
npm run build     # build de producción
npm run preview   # sirve el build localmente
npm run lint      # linting con oxlint
```

## Estado actual

Versión por estaciones en desarrollo. La migración `0020_estaciones_roles.sql` y la función `crear-usuario` se aplican junto con la publicación de la web, no antes.
