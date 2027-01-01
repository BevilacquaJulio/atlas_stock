import type { AuthUser, Cargo } from '../auth/auth.types';

export interface Usuario extends AuthUser {
  ativo: boolean;
}

export interface UsuarioCreateValues {
  nome: string;
  email: string;
  senha: string;
  cargo: Cargo;
}

/** Só os campos alterados: a API encerra as sessões do usuário a cada mudança. */
export interface UsuarioUpdateValues {
  cargo?: Cargo;
  ativo?: boolean;
  senha?: string;
}
