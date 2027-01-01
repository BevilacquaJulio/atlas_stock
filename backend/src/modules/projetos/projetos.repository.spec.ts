import { describe, it, expect, vi } from 'vitest';
import { ProjetosRepository } from './projetos.repository';
import type { PrismaService } from '../../prisma/prisma.service';

const mudar = async (count: number, destinos = [{ id: 5 }]) => {
  const tx = {
    projeto: {
      updateMany: vi.fn(() => Promise.resolve({ count })),
      findUniqueOrThrow: vi.fn(() => Promise.resolve({ id: 1 })),
    },
    projetoHistorico: { create: vi.fn() },
    webhookDestino: { findMany: vi.fn(() => Promise.resolve(destinos)) },
    webhookEvento: { create: vi.fn() },
  };
  const prisma = { $transaction: (fn: (t: unknown) => unknown) => fn(tx) };
  const resultado = await new ProjetosRepository(
    prisma as unknown as PrismaService,
  ).updateStatus(1, {
    status: 'EM_ANDAMENTO',
    statusAnterior: 'AGUARDANDO',
    observacao: null,
    usuarioId: 1,
  });
  return { tx, resultado };
};

describe('ProjetosRepository.updateStatus', () => {
  it('só muda a partir do status lido e grava o evento na mesma transação', async () => {
    const { tx, resultado } = await mudar(1);
    expect(tx.projeto.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 1, status: 'AGUARDANDO' } }),
    );
    expect(tx.webhookEvento.create).toHaveBeenCalledWith({
      data: {
        tipo: 'projeto.status_alterado',
        dados: {
          projetoId: 1,
          statusAnterior: 'AGUARDANDO',
          statusNovo: 'EM_ANDAMENTO',
        },
        entregas: { create: [{ destinoId: 5 }] },
      },
    });
    expect(resultado).toEqual({ id: 1 });
  });

  it('quem perde a corrida não grava histórico nem evento', async () => {
    const { tx, resultado } = await mudar(0);
    expect(resultado).toBeNull();
    expect(tx.projetoHistorico.create).not.toHaveBeenCalled();
    expect(tx.webhookEvento.create).not.toHaveBeenCalled();
  });

  it('sem destino ativo, o status muda e nenhum evento é gravado', async () => {
    const { tx } = await mudar(1, []);
    expect(tx.projetoHistorico.create).toHaveBeenCalled();
    expect(tx.webhookEvento.create).not.toHaveBeenCalled();
  });
});
