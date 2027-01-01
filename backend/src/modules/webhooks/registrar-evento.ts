import type { Prisma } from '../../../generated/prisma/client';

/** Só IDs, status e quantidades: nome, CPF, telefone e endereço nunca saem do sistema. */
interface WebhookDados {
  'projeto.status_alterado': {
    projetoId: number;
    statusAnterior: string;
    statusNovo: string;
  };
  'compra.confirmada': { compraId: number };
  'produto.estoque_baixo': {
    produtoId: number;
    quantidadeEstoque: number;
    estoqueMinimo: number;
  };
}

/**
 * Grava o evento e uma entrega por destino ativo. Recebe a transação da operação
 * de propósito: operação desfeita não gera aviso, e aviso não se perde.
 */
export async function registrarEvento<T extends keyof WebhookDados>(
  tx: Prisma.TransactionClient,
  tipo: T,
  dados: WebhookDados[T],
): Promise<void> {
  const destinos = await tx.webhookDestino.findMany({
    where: { ativo: true },
    select: { id: true },
  });
  if (destinos.length === 0) return;

  await tx.webhookEvento.create({
    data: {
      tipo,
      dados,
      entregas: { create: destinos.map(({ id }) => ({ destinoId: id })) },
    },
  });
}
