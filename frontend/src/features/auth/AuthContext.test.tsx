import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import axios, { AxiosError, type AxiosResponse } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '../../app/ProtectedRoute';
import { AuthProvider } from './AuthContext';

const REFRESH_KEY = 'g5.refreshToken';

const recarregar = () =>
  render(
    <MemoryRouter>
      <AuthProvider>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route index element={<p>dentro</p>} />
          </Route>
          <Route path="/login" element={<p>tela de login</p>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );

describe('AuthProvider ao recarregar a página', () => {
  const post = vi.spyOn(axios, 'post');
  beforeEach(() => localStorage.setItem(REFRESH_KEY, 'T1'));

  it('API fora do ar: mantém a sessão salva e oferece tentar de novo', async () => {
    post.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));
    recarregar();
    expect(await screen.findByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
    expect(localStorage.getItem(REFRESH_KEY)).toBe('T1');
  });

  it('sessão recusada pela API: volta ao login', async () => {
    post.mockRejectedValue(
      new AxiosError('401', undefined, undefined, undefined, { status: 401 } as AxiosResponse),
    );
    recarregar();
    expect(await screen.findByText('tela de login')).toBeInTheDocument();
    expect(localStorage.getItem(REFRESH_KEY)).toBeNull();
  });
});
