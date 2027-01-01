import { describe, it, expect } from 'vitest';
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard';

const secret = 'segredo-de-teste';
const jwt = new JwtService();
const guard = new JwtAuthGuard(
  jwt,
  { get: () => secret } as unknown as ConfigService,
  { getAllAndOverride: () => false } as unknown as Reflector,
);

const autenticar = (claims: object) => {
  const request: { headers: object; user?: unknown } = {
    headers: { authorization: `Bearer ${jwt.sign(claims, { secret })}` },
  };
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { request, resultado: guard.canActivate(context) };
};

describe('JwtAuthGuard', () => {
  it('aceita o token de acesso e anexa o usuário', async () => {
    const { request, resultado } = autenticar({
      sub: 1,
      nome: 'Ana',
      email: 'a@b.com',
      cargo: 'OPERADOR',
    });
    await expect(resultado).resolves.toBe(true);
    expect(request.user).toMatchObject({ id: 1, cargo: 'OPERADOR' });
  });

  it('recusa o token de desbloqueio do financeiro', async () => {
    const { request, resultado } = autenticar({
      sub: 1,
      purpose: 'financeiro_unlock',
    });
    await expect(resultado).rejects.toBeInstanceOf(UnauthorizedException);
    expect(request.user).toBeUndefined();
  });
});
