import { Navigate, Route, Routes } from 'react-router-dom'
import { ProtectedRoute } from './components/ProtectedRoute'
import { useAppNativa } from './hooks/useAppNativa'
import { EstacionPagina } from './pages/Estacion'
import { Inicio } from './pages/Inicio'
import { Login } from './pages/Login'
import { OrdenDetalle } from './pages/OrdenDetalle'
import { Pedidos } from './pages/Pedidos'
import { Planificacion } from './pages/Planificacion'
import { UsuarioNuevo } from './pages/UsuarioNuevo'
import { Usuarios } from './pages/Usuarios'

/* Vista general y Usuarios son del administrador; cada operario entra a su estación.
   Despachos (pages/Despachos.tsx) queda en el código, sin ruta, para la versión siguiente. */
function App() {
  useAppNativa()
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Inicio />
          </ProtectedRoute>
        }
      />

      <Route
        path="/pedidos"
        element={
          <ProtectedRoute roles={['administrador']}>
            <Pedidos />
          </ProtectedRoute>
        }
      />
      <Route
        path="/planificacion"
        element={
          <ProtectedRoute roles={['administrador']}>
            <Planificacion />
          </ProtectedRoute>
        }
      />
      <Route
        path="/pedidos/:id"
        element={
          <ProtectedRoute roles={['administrador']}>
            <OrdenDetalle />
          </ProtectedRoute>
        }
      />

      <Route
        path="/estacion"
        element={
          <ProtectedRoute roles={['operario']}>
            <EstacionPagina />
          </ProtectedRoute>
        }
      />

      <Route
        path="/usuarios"
        element={
          <ProtectedRoute roles={['administrador']}>
            <Usuarios />
          </ProtectedRoute>
        }
      />
      <Route
        path="/usuarios/nuevo"
        element={
          <ProtectedRoute roles={['administrador']}>
            <UsuarioNuevo />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default App
