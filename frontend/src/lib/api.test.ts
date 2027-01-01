import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import axios, { AxiosError, type AxiosResponse } from 'axios';

const REFRESH_KEY = 'g5.refreshToken';
const erro = (status?: number) =>
  new AxiosError(
    'falhou',
    status ? undefined : 'ERR_NETWORK',
    undefined,
    undefined,
    status ? ({ status, data: {} } as AxiosResponse) : undefined,
  );

/** Cada import após resetModules tem estado próprio, como uma aba; o localStorage é comum. */
async function abrirAba() {
  vi.resetModules();
  return import('./api');
}

describe('renovação da sessão', () => {
  const post = vi.spyOn(axios, 'post');

  beforeEach(() => {
    localStorage.setItem(REFRESH_KEY, 'T1');
    // Como a API: cada refresh token vale uma vez só.
    let atual = 1;
    post.mockReset().mockImplementation(async (_url, body) => {
      await new Promise((r) => setTimeout(r, 10));
      if ((body as { refreshToken: string }).refreshToken !== `T${atual}`) throw erro(401);
      atual += 1;
      return { data: { accessToken: `A${atual}`, refreshToken: `T${atual}` } };
    });
    // jsdom não tem Web Locks.
    let fila: Promise<unknown> = Promise.resolve();
    vi.stubGlobal('navigator', {
      locks: {
        request: (_nome: string, fn: () => Promise<unknown>) => {
          const vez = fila.then(fn);
          fila = vez.catch(() => undefined);
          return vez;
        },
      },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('duas abas renovam uma de cada vez e as duas seguem logadas', async () => {
    const a = await abrirAba();
    const b = await abrirAba();
    await expect(
      Promise.all([a.refreshAccessToken(), b.refreshAccessToken()]),
    ).resolves.toEqual(['A2', 'A3']);
    expect(localStorage.getItem(REFRESH_KEY)).toBe('T3');
  });

  it('pedidos simultâneos na mesma aba usam uma renovação só', async () => {
    const aba = await abrirAba();
    await Promise.all([aba.refreshAccessToken(), aba.refreshAccessToken()]);
    expect(post).toHaveBeenCalledOnce();
  });

  it.each([
    ['rede fora mantém', undefined, false],
    ['429 mantém', 429, false],
    ['502 durante o deploy mantém', 502, false],
    ['401 da API encerra', 401, true],
  ])('renovação com %s a sessão', async (_caso, status, encerra) => {
    const aba = await abrirAba();
    const expirou = vi.fn();
    window.addEventListener(aba.SESSION_EXPIRED_EVENT, expirou);
    post.mockRejectedValue(erro(status));
    aba.api.defaults.adapter = async (config) => {
      throw new AxiosError('401', undefined, config, undefined, {
        status: 401,
        data: {},
      } as AxiosResponse);
    };

    await expect(aba.api.get('/clientes')).rejects.toThrow();
    expect(expirou).toHaveBeenCalledTimes(encerra ? 1 : 0);
    expect(localStorage.getItem(REFRESH_KEY)).toBe(encerra ? null : 'T1');
    window.removeEventListener(aba.SESSION_EXPIRED_EVENT, expirou);
  });
});
