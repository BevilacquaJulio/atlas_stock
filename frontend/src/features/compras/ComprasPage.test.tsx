import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { Cargo } from '../auth/auth.types';
import ComprasPage from './ComprasPage';

let cargo: Cargo;
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { cargo } }) }));

const compra = (id: number, status: string) => ({
  id,
  status,
  dataCompra: '2026-12-31',
  valorTotal: '10',
  fornecedor: { nomeRazaoSocial: `Fornecedor ${id}` },
});

const acoes = async (fornecedor: string) => {
  const linha = (await screen.findByText(fornecedor)).closest('tr')!;
  return within(linha)
    .getAllByRole('button')
    .map((b) => b.textContent);
};

describe('ComprasPage', () => {
  it.each<[Cargo, string[], string[]]>([
    ['OPERADOR', ['Detalhes'], ['Detalhes', 'Confirmar']],
    [
      'GERENTE',
      ['Detalhes', 'Pagar', 'Cancelar'],
      ['Detalhes', 'Confirmar', 'Estornar', 'Cancelar'],
    ],
  ])('%s vê só as ações do seu cargo', async (atual, aPagar, paga) => {
    cargo = atual;
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { data: [compra(1, 'A_PAGAR'), compra(2, 'PAGO')], total: 2, page: 1, limit: 20 },
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ComprasPage />
      </QueryClientProvider>,
    );
    expect(await acoes('Fornecedor 1')).toEqual(aPagar);
    expect(await acoes('Fornecedor 2')).toEqual(paga);
  });
});
