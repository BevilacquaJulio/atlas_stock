import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { MovimentacaoForm } from './MovimentacaoForm';

vi.mock('../produtos/produtos.api', () => ({
  listProdutos: async () => ({
    data: [{ id: 3, codigo: 'P3', nome: 'Vidro' }],
    total: 1,
    page: 1,
    limit: 100,
  }),
}));

async function enviar(custo: string) {
  const onSubmit = vi.fn();
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MovimentacaoForm onSubmit={onSubmit} />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(container.querySelector('option[value="3"]')).not.toBeNull(),
  );
  fireEvent.change(container.querySelector('select[name="produtoId"]')!, {
    target: { value: '3' },
  });
  if (custo) await userEvent.type(screen.getByLabelText(/custo unitário/i), custo);
  fireEvent.submit(container.querySelector('form')!);
  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  return onSubmit.mock.calls[0][0];
}

describe('MovimentacaoForm', () => {
  it('custo em branco vai como ausente, para a API usar o custo do produto', async () => {
    expect((await enviar('')).custoUnitario).toBeUndefined();
  });

  it('custo zero digitado continua sendo zero', async () => {
    expect((await enviar('0')).custoUnitario).toBe(0);
  });
});
