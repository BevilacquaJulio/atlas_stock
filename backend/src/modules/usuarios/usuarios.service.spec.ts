import { beforeEach, describe, it, expect, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { UsuariosRepository } from './usuarios.repository';
import { UsuariosService } from './usuarios.service';
import type { PrismaService } from '../../prisma/prisma.service';

describe('UsuariosService.update', () => {
  const tx = {
    $queryRaw: vi.fn(),
    refreshToken: { deleteMany: vi.fn() },
    usuario: { update: vi.fn() },
  };
  const findUnique = vi.fn();
  const service = new UsuariosService(
    new UsuariosRepository({
      usuario: { findUnique },
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService),
  );

  beforeEach(() => {
    vi.clearAllMocks();
    findUnique.mockResolvedValue({ id: 1 });
    tx.$queryRaw.mockResolvedValue([{ id: 1 }]);
    tx.usuario.update.mockResolvedValue({ id: 1 });
  });

  it('o último administrador ativo não é desativado nem rebaixado', async () => {
    for (const mudanca of [{ ativo: false }, { cargo: 'GERENTE' as const }]) {
      await expect(service.update(1, mudanca)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    expect(tx.usuario.update).not.toHaveBeenCalled();
    expect(tx.refreshToken.deleteMany).not.toHaveBeenCalled();
  });

  it('com outro administrador ativo, a mudança passa', async () => {
    tx.$queryRaw.mockResolvedValue([{ id: 1 }, { id: 2 }]);
    await service.update(1, { ativo: false });
    expect(tx.usuario.update).toHaveBeenCalledOnce();
  });

  it('troca a senha por um hash e encerra as sessões', async () => {
    await service.update(1, { senha: 'uma-senha-nova' });
    const { data } = tx.usuario.update.mock.calls[0][0] as {
      data: { senha: string };
    };
    expect(await bcrypt.compare('uma-senha-nova', data.senha)).toBe(true);
    expect(tx.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { usuarioId: 1 },
    });
  });

  it('usuário inexistente é 404', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.update(9, { ativo: true })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
