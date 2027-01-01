import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../../lib/api';
import FinanceiroPage from './FinanceiroPage';

vi.mock('../auth/useAuth', () => ({
  useAuth: () => ({ user: { cargo: 'ADMINISTRADOR' }, status: 'authenticated' }),
}));

const despesas = [
  { id: 1, descricao: 'Compra cancelada', valor: '10', status: 'CANCELADA', compraId: 50 },
  { id: 2, descricao: 'Compra aberta', valor: '20', status: 'A_PAGAR', compraId: 51 },
  { id: 3, descricao: 'Aluguel', valor: '30', status: 'A_PAGAR', compraId: null },
];
const resumo = {
  despesasAPagar: { total: 0, quantidade: 0 },
  receitasAReceber: { total: 0, quantidade: 0 },
};

const renderPage = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <FinanceiroPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const linha = async (texto: string) =>
  within((await screen.findByText(texto)).closest('tr')!);

describe('FinanceiroPage', () => {
  const get = vi.spyOn(api, 'get');
  const post = vi.spyOn(api, 'post');
  const patch = vi.spyOn(api, 'patch');
  let falharLista = false;

  beforeEach(() => {
    falharLista = false;
    post.mockReset().mockResolvedValue({ data: {} });
    patch.mockReset().mockResolvedValue({ data: {} });
    get.mockImplementation(async (url) => {
      if (url.includes('status')) return { data: { desbloqueado: true } };
      if (url.includes('resumo')) return { data: resumo };
      if (url.includes('categorias')) return { data: [{ id: 1, nome: 'Fixa' }] };
      if (falharLista) throw new Error('fora do ar');
      return { data: { data: despesas, total: 3, page: 1, limit: 20 } };
    });
  });

  it('despesa cancelada aparece como cancelada', async () => {
    renderPage();
    expect((await linha('Compra cancelada')).getByText('Cancelada')).toBeInTheDocument();
  });

  it('despesa de compra é paga pela tela de Compras; a avulsa, aqui', async () => {
    renderPage();
    const compra = await linha('Compra aberta');
    expect(compra.queryByRole('button', { name: 'Pagar' })).toBeNull();
    expect(compra.getByRole('link', { name: 'Pagar em Compras' })).toHaveAttribute(
      'href',
      '/compras',
    );
    await userEvent.click((await linha('Aluguel')).getByRole('button', { name: 'Pagar' }));
    await waitFor(() => expect(patch).toHaveBeenCalledOnce());
  });

  it('avisa quando o pagamento falha', async () => {
    const alerta = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    patch.mockRejectedValue(new Error('recusado'));
    renderPage();
    await userEvent.click((await linha('Aluguel')).getByRole('button', { name: 'Pagar' }));
    await waitFor(() => expect(alerta).toHaveBeenCalledOnce());
  });

  it('falha ao carregar a lista não parece lista vazia', async () => {
    falharLista = true;
    renderPage();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('Nenhum registro encontrado')).toBeNull();
  });

  it('salva despesa sem categoria e mostra os campos que faltam', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Nova despesa' }));
    const form = document.querySelector<HTMLFormElement>('#despesa-form')!;
    fireEvent.submit(form);
    expect(await within(form).findByText('Informe a descrição.')).toBeInTheDocument();
    expect(within(form).getByText('Informe um valor maior que zero.')).toBeInTheDocument();

    await userEvent.type(within(form).getByLabelText('Descrição'), 'Luz');
    fireEvent.change(within(form).getByLabelText('Valor (R$)'), { target: { value: '100' } });
    fireEvent.submit(form);
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(post.mock.calls[0][1]).toMatchObject({ descricao: 'Luz', valor: 100 });
  });
});
