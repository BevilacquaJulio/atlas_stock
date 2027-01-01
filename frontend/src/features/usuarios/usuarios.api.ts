import { api } from '../../lib/api';
import type {
  Usuario,
  UsuarioCreateValues,
  UsuarioUpdateValues,
} from './usuarios.types';

export async function listUsuarios(): Promise<Usuario[]> {
  const { data } = await api.get<Usuario[]>('/usuarios');
  return data;
}

export async function createUsuario(
  values: UsuarioCreateValues,
): Promise<Usuario> {
  const { data } = await api.post<Usuario>('/usuarios', values);
  return data;
}

export async function updateUsuario(
  id: number,
  values: UsuarioUpdateValues,
): Promise<Usuario> {
  const { data } = await api.patch<Usuario>(`/usuarios/${id}`, values);
  return data;
}
