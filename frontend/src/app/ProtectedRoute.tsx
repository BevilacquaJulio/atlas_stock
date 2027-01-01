import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../features/auth/useAuth';
import { Button } from '../components/Button';
import { EmptyState, Spinner } from '../components/feedback';

export function ProtectedRoute() {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner label="Verificando sessão…" />
      </div>
    );
  }

  if (status === 'offline') {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4">
        <EmptyState
          title="Sem conexão com o servidor"
          description="Sua sessão continua salva. Tente de novo em instantes."
          action={
            <Button onClick={() => window.location.reload()}>
              Tentar novamente
            </Button>
          }
        />
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}
