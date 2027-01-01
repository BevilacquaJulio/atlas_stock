export type Cargo = 'ADMINISTRADOR' | 'GERENTE' | 'OPERADOR';

export const CARGO_LABEL: Record<Cargo, string> = {
  ADMINISTRADOR: 'Administrador',
  GERENTE: 'Gerente',
  OPERADOR: 'Operador',
};

export interface AuthUser {
  id: number;
  nome: string;
  email: string;
  cargo: Cargo;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}
