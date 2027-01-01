import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { api } from '../../lib/api';
import ProjetoDetalhesPage from './ProjetoDetalhesPage';

const projeto = {
  id: 5,
  status: 'EM_ANDAMENTO',
  valorOrcado: '0',
  checklist: [],
  consumos: [],
  historico: [],
};
const produtos = { data: [{ id: 3, codigo: 'P3', nome: 'Vidro' }], total: 1 };

async function abrirConsumo() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/projetos/5']}>
        <Routes>
          <Route path="/projetos/:id" element={<ProjetoDetalhesPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'Registrar consumo' }),
  );
  await waitFor(() =>
    expect(document.querySelector('option[value="3"]')).not.toBeNull(),
  );
  const form = document.querySelector<HTMLFormElement>('#projeto-consumo-form')!;
  const escolher = (name: string, value: string) =>
    fireEvent.change(form.querySelector(`select[name="${name}"]`)!, {
      target: { value },
    });
  return { form, escolher };
}

describe('ProjetoDetalhesPage: registrar consumo', () => {
  const post = vi.spyOn(api, 'post');

  beforeEach(() => {
    post.mockReset().mockResolvedValue({ data: {} });
    vi.spyOn(api, 'get').mockImplementation(async (url) => ({
      data: url.includes('projetos') ? projeto : produtos,
    }));
  });

  it('salva um serviço sem exigir produto', async () => {
    const { form, escolher } = await abrirConsumo();
    escolher('tipo', 'SERVICO');
    await userEvent.type(screen.getByLabelText('Descrição do serviço'), 'Solda');
    fireEvent.submit(form);

    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(post.mock.calls[0][1]).toMatchObject({
      tipo: 'SERVICO',
      descricao: 'Solda',
    });
  });

  it.each([
    ['SERVICO', 'Informe a descrição do serviço.'],
    ['PRODUTO', 'Selecione o produto.'],
  ])('mostra o que falta quando o tipo é %s', async (tipo, mensagem) => {
    const { form, escolher } = await abrirConsumo();
    escolher('tipo', tipo);
    fireEvent.submit(form);

    expect(await screen.findByText(mensagem)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });
});
