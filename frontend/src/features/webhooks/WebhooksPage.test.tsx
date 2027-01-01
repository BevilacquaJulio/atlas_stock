import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { api } from '../../lib/api';
import WebhooksPage from './WebhooksPage';

const destino = {
  id: 1,
  url: 'https://exemplo.test/hook',
  ativo: true,
  createdAt: '2027-01-01T12:00:00Z',
};
const entrega = {
  id: 7,
  status: 'FALHOU',
  tentativas: 6,
  proximaTentativaEm: '2027-01-01T12:00:00Z',
  erro: 'O destino respondeu HTTP 500.',
  entregueEm: null,
  createdAt: '2027-01-01T12:00:00Z',
  destino,
  evento: {
    tipo: 'projeto.status_alterado',
    dados: { projetoId: 12, statusAnterior: 'AGUARDANDO', statusNovo: 'EM_ANDAMENTO' },
  },
};
const entregue = {
  ...entrega,
  id: 8,
  status: 'ENTREGUE',
  entregueEm: '2027-01-01T12:00:00Z',
  evento: { tipo: 'compra.confirmada', dados: { compraId: 3 } },
};

describe('WebhooksPage', () => {
  const patch = vi.spyOn(api, 'patch');
  const post = vi.spyOn(api, 'post');

  beforeEach(() => {
    vi.spyOn(api, 'get').mockImplementation((url) =>
      Promise.resolve({
        data: url.endsWith('destinos')
          ? [destino]
          : { data: [entrega, entregue], total: 2, page: 1, limit: 20 },
      }),
    );
    patch.mockReset().mockResolvedValue({ data: destino });
    post.mockReset().mockResolvedValue({ data: {} });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <WebhooksPage />
      </QueryClientProvider>,
    );
  });

  it('cadastra o destino e mostra o segredo só naquele momento', async () => {
    post.mockResolvedValue({ data: { ...destino, segredo: 'whsec_teste' } });
    await userEvent.click(screen.getByRole('button', { name: 'Novo destino' }));
    const modal = within(screen.getByRole('dialog'));
    await userEvent.type(modal.getByLabelText('URL do destino'), destino.url);
    await userEvent.click(modal.getByRole('button', { name: 'Salvar' }));
    expect(await modal.findByLabelText('Segredo')).toHaveValue('whsec_teste');
    expect(post).toHaveBeenCalledWith('/webhooks/destinos', { url: destino.url });

    await userEvent.click(modal.getByRole('button', { name: 'Já guardei' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Novo destino' }));
    expect(screen.queryByDisplayValue('whsec_teste')).toBeNull();
  });

  it('mostra a recusa da API sem fechar o modal', async () => {
    post.mockRejectedValue(new Error('recusado'));
    await userEvent.click(screen.getByRole('button', { name: 'Novo destino' }));
    const modal = within(screen.getByRole('dialog'));
    await userEvent.type(modal.getByLabelText('URL do destino'), destino.url);
    await userEvent.click(modal.getByRole('button', { name: 'Salvar' }));
    expect(await modal.findByRole('alert')).toBeInTheDocument();
  });

  it('descreve os eventos e reenvia só o que falhou', async () => {
    expect(
      await screen.findByText('Projeto #12: Aguardando → Em andamento'),
    ).toBeInTheDocument();
    expect(screen.getByText('Compra #3 confirmada')).toBeInTheDocument();
    // Um único botão: a entrega concluída não pode ser reenviada.
    await userEvent.click(screen.getByRole('button', { name: 'Reenviar' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/webhooks/entregas/7/reenviar'),
    );
  });

  it('desativa um destino', async () => {
    await userEvent.click(
      await screen.findByRole('button', { name: `Desativar ${destino.url}` }),
    );
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/webhooks/destinos/1', { ativo: false }),
    );
  });
});
