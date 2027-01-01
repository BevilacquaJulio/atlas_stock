import { api } from '../../lib/api';
import type { Paginated } from '../../lib/types';
import type {
  WebhookDestino,
  WebhookDestinoCriado,
  WebhookEntrega,
} from './webhooks.types';

export async function listDestinos(): Promise<WebhookDestino[]> {
  const { data } = await api.get<WebhookDestino[]>('/webhooks/destinos');
  return data;
}

export async function createDestino(url: string): Promise<WebhookDestinoCriado> {
  const { data } = await api.post<WebhookDestinoCriado>('/webhooks/destinos', {
    url,
  });
  return data;
}

export async function updateDestino(id: number, ativo: boolean): Promise<void> {
  await api.patch(`/webhooks/destinos/${id}`, { ativo });
}

export async function listEntregas(
  page: number,
): Promise<Paginated<WebhookEntrega>> {
  const { data } = await api.get<Paginated<WebhookEntrega>>(
    '/webhooks/entregas',
    { params: { page } },
  );
  return data;
}

export async function reenviarEntrega(id: number): Promise<void> {
  await api.post(`/webhooks/entregas/${id}/reenviar`);
}
