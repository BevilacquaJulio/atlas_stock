import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createUsuario, listUsuarios, updateUsuario } from './usuarios.api';
import type {
  UsuarioCreateValues,
  UsuarioUpdateValues,
} from './usuarios.types';

const KEY = ['usuarios'];

export function useUsuarios() {
  return useQuery({ queryKey: KEY, queryFn: listUsuarios });
}

export function useCreateUsuario() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values: UsuarioCreateValues) => createUsuario(values),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useUpdateUsuario() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: number; values: UsuarioUpdateValues }) =>
      updateUsuario(input.id, input.values),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}
