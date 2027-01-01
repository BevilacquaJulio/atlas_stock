import axios, {
  AxiosError,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';
import { tokenStore } from './token-store';
import { financeiroUnlockStore } from './financeiro-unlock';
import { queryClient } from '../app/queryClient';

const baseURL = import.meta.env.VITE_API_URL ?? '/api';

/** Cliente HTTP central. Toda chamada à API passa por aqui. */
export const api = axios.create({ baseURL });

/** Emitido quando a sessão expira de vez (refresh falhou). */
export const SESSION_EXPIRED_EVENT = 'g5:session-expired';

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = tokenStore.getAccess();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const url = config.url ?? '';
  if (url.includes('/financeiro') && !url.includes('/desbloquear')) {
    const finToken = financeiroUnlockStore.get();
    if (finToken) {
      config.headers['X-Financeiro-Token'] = finToken;
    }
  }
  return config;
});

interface RetriableConfig extends AxiosRequestConfig {
  _retry?: boolean;
}

let refreshingPromise: Promise<string> | null = null;

/**
 * Renova access token usando o refresh token persistido. Cada refresh token vale
 * uma vez só, então a aba renova uma vez por vez e as abas esperam umas às outras.
 */
export function refreshAccessToken(): Promise<string> {
  refreshingPromise ??= renovarComTrava().finally(() => {
    refreshingPromise = null;
  });
  return refreshingPromise;
}

async function renovarComTrava(): Promise<string> {
  // Web Locks só existe em HTTPS ou localhost; sem ele, vale a trava da aba.
  return navigator.locks
    ? navigator.locks.request('g5.refresh', renovarTokens)
    : renovarTokens();
}

/**
 * A API recusou a sessão (ou não há sessão salva). Rede fora, 429 e 5xx são
 * temporários e não devem deslogar ninguém.
 */
export function isSessaoRecusada(error: unknown): boolean {
  if (!(error instanceof AxiosError)) return true;
  return error.response?.status === 401 || error.response?.status === 400;
}

async function renovarTokens(): Promise<string> {
  // Lido aqui, já com a trava: outra aba pode ter acabado de trocar o token.
  const refreshToken = tokenStore.getRefresh();
  if (!refreshToken) throw new Error('Sem refresh token.');

  // axios "cru" para não recair no interceptor e evitar loop.
  const { data } = await axios.post<{
    accessToken: string;
    refreshToken: string;
  }>(
    `${baseURL}/auth/refresh`,
    { refreshToken },
    // Uma renovação pendurada seguraria todas as abas.
    { timeout: 15_000 },
  );

  tokenStore.setAccess(data.accessToken);
  tokenStore.setRefresh(data.refreshToken);
  return data.accessToken;
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as (RetriableConfig & InternalAxiosRequestConfig) | undefined;

    if (error.response?.status === 403 && original?.headers?.['X-Financeiro-Token']) {
      // Desbloqueio expirado ou recusado: descarta os dados e volta à tela de senha.
      financeiroUnlockStore.clear();
      queryClient.removeQueries({
        predicate: (q) => q.queryKey[0] === 'financeiro' && q.queryKey[1] !== 'status',
      });
    }

    const isPublicAuthRoute =
      original?.url?.includes('/auth/login') ||
      original?.url?.includes('/auth/refresh') ||
      original?.url?.includes('/auth/logout');

    if (
      error.response?.status === 401 &&
      original &&
      !original._retry &&
      !isPublicAuthRoute
    ) {
      original._retry = true;
      try {
        const newToken = await refreshAccessToken();
        original.headers.Authorization = `Bearer ${newToken}`;
        return api(original);
      } catch (refreshError) {
        if (isSessaoRecusada(refreshError)) {
          tokenStore.clear();
          window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
        }
      }
    }
    return Promise.reject(error);
  },
);

/** Extrai a mensagem do envelope de erro do backend `{ error: { code, message } }`. */
export function getApiErrorMessage(error: unknown, fallback = 'Ocorreu um erro.'): string {
  if (error instanceof AxiosError) {
    const data = error.response?.data as
      | { error?: { message?: string } }
      | undefined;
    return data?.error?.message ?? error.message ?? fallback;
  }
  return fallback;
}
