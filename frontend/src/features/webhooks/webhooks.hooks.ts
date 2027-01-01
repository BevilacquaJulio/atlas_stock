import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  createDestino,
  listDestinos,
  listEntregas,
  reenviarEntrega,
  updateDestino,
} from './webhooks.api';

const KEY = ['webhooks'];

export function useDestinos() {
  return useQuery({ queryKey: [...KEY, 'destinos'], queryFn: listDestinos });
}

export function useEntregas(page: number) {
  return useQuery({
    queryKey: [...KEY, 'entregas', page],
    queryFn: () => listEntregas(page),
    placeholderData: (prev) => prev,
    // O worker entrega em segundo plano; sem isto a tela ficaria parada em "Pendente".
    refetchInterval: 10_000,
  });
}

/** Mudar um destino também muda a situação das entregas dele. */
function useWebhookMutation<TInput, TOutput>(
  mutationFn: (input: TInput) => Promise<TOutput>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export const useCreateDestino = () => useWebhookMutation(createDestino);

export const useUpdateDestino = () =>
  useWebhookMutation(({ id, ativo }: { id: number; ativo: boolean }) =>
    updateDestino(id, ativo),
  );

export const useReenviarEntrega = () => useWebhookMutation(reenviarEntrega);
