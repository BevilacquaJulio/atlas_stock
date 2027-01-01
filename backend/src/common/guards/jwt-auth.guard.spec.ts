import { beforeEach, describe, it, expect, vi } from 'vitest';
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard';
import type { UsuariosRepository } from '../../modules/usuarios/usuarios.repository';

const secret = 'segredo-de-teste';
const jwt = new JwtService();
const findById = vi.fn();
const guard = new JwtAuthGuard(
  jwt,
  { get: () => secret } as unknown as ConfigService,
  { getAllAndOverride: () => false } as unknown as Reflector,
  { findById } as unknown as UsuariosRepository,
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

const ana = { id: 1, nome: 'Ana', email: 'a@b.com', ativo: true };

describe('JwtAuthGuard', () => {
  beforeEach(() => {
    findById.mockReset().mockResolvedValue({ ...ana, cargo: 'OPERADOR' });
  });

  it('usa o cargo atual do banco, não o do token', async () => {
    const { request, resultado } = autenticar({
      sub: 1,
      cargo: 'ADMINISTRADOR',
    });
    await expect(resultado).resolves.toBe(true);
    expect(request.user).toMatchObject({ id: 1, cargo: 'OPERADOR' });
  });

  it('recusa na hora o token de usuário desativado ou inexistente', async () => {
    for (const usuario of [{ ...ana, ativo: false }, null]) {
      findById.mockResolvedValue(usuario);
      const { resultado } = autenticar({ sub: 1 });
      await expect(resultado).rejects.toBeInstanceOf(UnauthorizedException);
    }
  });

  it('banco fora do ar não vira sessão inválida', async () => {
    findById.mockRejectedValue(new Error('sem conexão'));
    await expect(autenticar({ sub: 1 }).resultado).rejects.toThrow(
      'sem conexão',
    );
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
