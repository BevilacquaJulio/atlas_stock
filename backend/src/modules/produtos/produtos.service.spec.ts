import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { ProdutosService } from './produtos.service';
import { ProdutosRepository } from './produtos.repository';
import type { PrismaService } from '../../prisma/prisma.service';

const montar = (movimentacoes: number, itensCompra: number) => {
  const prisma = {
    produto: {
      findUnique: vi.fn().mockResolvedValue({ id: 9 }),
      delete: vi.fn(),
    },
    movimentacao: { count: vi.fn().mockResolvedValue(movimentacoes) },
    compraItem: { count: vi.fn().mockResolvedValue(itensCompra) },
  };
  const repo = new ProdutosRepository(prisma as unknown as PrismaService);
  return { prisma, service: new ProdutosService(repo) };
};

describe('ProdutosService.removePermanent', () => {
  it.each([
    ['movimentação', 1, 0],
    ['compra ainda não recebida', 0, 1],
  ])('recusa produto com %s', async (_caso, movimentacoes, itensCompra) => {
    const { prisma, service } = montar(movimentacoes, itensCompra);
    await expect(service.removePermanent(9)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.produto.delete).not.toHaveBeenCalled();
  });

  it('exclui produto sem vínculos', async () => {
    const { prisma, service } = montar(0, 0);
    await service.removePermanent(9);
    expect(prisma.produto.delete).toHaveBeenCalledOnce();
  });
});
