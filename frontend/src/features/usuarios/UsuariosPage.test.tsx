import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { api } from '../../lib/api';
import UsuariosPage from './UsuariosPage';

const ana = { id: 2, nome: 'Ana', email: 'ana@exemplo.test', cargo: 'GERENTE', ativo: true };

const abrirEdicao = async () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <UsuariosPage />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Editar Ana' }));
  return within(screen.getByRole('dialog'));
};

describe('UsuariosPage', () => {
  const patch = vi.spyOn(api, 'patch');
  const post = vi.spyOn(api, 'post');

  beforeEach(() => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: [ana] });
    patch.mockReset().mockResolvedValue({ data: ana });
    post.mockReset().mockResolvedValue({ data: ana });
  });

  it('envia só o que mudou', async () => {
    const modal = await abrirEdicao();
    await userEvent.click(modal.getByRole('switch', { name: 'Ativo' }));
    await userEvent.click(modal.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/usuarios/2', { ativo: false }),
    );
  });

  it('salvar sem mudanças não encerra a sessão de ninguém', async () => {
    const modal = await abrirEdicao();
    await userEvent.click(modal.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patch).not.toHaveBeenCalled();
  });

  it('abrir outro usuário logo em seguida não herda o formulário anterior', async () => {
    const beto = { ...ana, id: 3, nome: 'Beto', cargo: 'OPERADOR' };
    vi.spyOn(api, 'get').mockResolvedValue({ data: [ana, beto] });
    const modal = await abrirEdicao();
    fireEvent.click(modal.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar Beto' }));
    fireEvent.submit(document.querySelector('#usuario-form')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patch).not.toHaveBeenCalled();
  });

  it('recusa senha nova curta e mostra o erro da API', async () => {
    const modal = await abrirEdicao();
    await userEvent.type(modal.getByLabelText('Nova senha'), 'curta');
    await userEvent.click(modal.getByRole('button', { name: 'Salvar' }));
    expect(await modal.findByText('Mínimo de 12 caracteres.')).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();

    patch.mockRejectedValue(new Error('recusado'));
    await userEvent.type(modal.getByLabelText('Nova senha'), '-agora-longa');
    await userEvent.click(modal.getByRole('button', { name: 'Salvar' }));
    expect(await modal.findByRole('alert')).toBeInTheDocument();
  });

  it('cria usuário com o cargo padrão de operador', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <UsuariosPage />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Novo usuário' }));
    const modal = within(screen.getByRole('dialog'));
    await userEvent.type(modal.getByLabelText('Nome'), 'Beto');
    await userEvent.type(modal.getByLabelText('E-mail'), 'beto@exemplo.test');
    await userEvent.type(modal.getByLabelText('Senha'), 'senha-bem-longa');
    await userEvent.click(modal.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/usuarios', {
        nome: 'Beto',
        email: 'beto@exemplo.test',
        senha: 'senha-bem-longa',
        cargo: 'OPERADOR',
      }),
    );
  });
});
