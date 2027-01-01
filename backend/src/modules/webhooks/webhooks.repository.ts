import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { Prisma, WebhookEntrega } from '../../../generated/prisma/client';

/** Campos públicos do destino — NUNCA inclui `segredoCifrado`. */
const destinoSelect = {
  id: true,
  url: true,
  ativo: true,
  createdAt: true,
} satisfies Prisma.WebhookDestinoSelect;

@Injectable()
export class WebhooksRepository {
  constructor(private readonly prisma: PrismaService) {}

  listDestinos() {
    return this.prisma.webhookDestino.findMany({
      select: destinoSelect,
      orderBy: { id: 'desc' },
    });
  }

  createDestino(url: string, segredoCifrado: string) {
    return this.prisma.webhookDestino.create({
      data: { url, segredoCifrado },
      select: destinoSelect,
    });
  }

  findDestino(id: number) {
    return this.prisma.webhookDestino.findUnique({
      where: { id },
      select: destinoSelect,
    });
  }

  updateDestino(id: number, ativo: boolean) {
    return this.prisma.webhookDestino.update({
      where: { id },
      data: { ativo },
      select: destinoSelect,
    });
  }

  async findEntregas(skip: number, take: number) {
    const [data, total] = await Promise.all([
      this.prisma.webhookEntrega.findMany({
        skip,
        take,
        orderBy: { id: 'desc' },
        include: {
          evento: true,
          destino: { select: { id: true, url: true, ativo: true } },
        },
      }),
      this.prisma.webhookEntrega.count(),
    ]);
    return { data, total };
  }

  /** `false` = a entrega não existe ou não está como falha. */
  async reabrirEntrega(id: number): Promise<boolean> {
    const { count } = await this.prisma.webhookEntrega.updateMany({
      where: { id, status: 'FALHOU' },
      data: {
        status: 'PENDENTE',
        tentativas: 0,
        proximaTentativaEm: new Date(),
      },
    });
    return count === 1;
  }

  /** Entregas de destino inativo esperam ele voltar. */
  findPendentes(take: number) {
    return this.prisma.webhookEntrega.findMany({
      where: {
        status: 'PENDENTE',
        proximaTentativaEm: { lte: new Date() },
        destino: { ativo: true },
      },
      take,
      orderBy: { proximaTentativaEm: 'asc' },
      select: { id: true, tentativas: true },
    });
  }

  findEntrega(id: number) {
    return this.prisma.webhookEntrega.findUniqueOrThrow({
      where: { id },
      include: { evento: true, destino: true },
    });
  }

  /** Já está na fila: só volta a ser publicada se ninguém a pegar até `ate`. */
  adiar({ id, tentativas }: EntregaPendente, ate: Date) {
    return this.prisma.webhookEntrega.updateMany({
      where: { id, status: 'PENDENTE', tentativas },
      data: { proximaTentativaEm: ate },
    });
  }

  /**
   * Conta a tentativa antes do envio e segura a entrega até `ate`. `false` =
   * outro worker pegou. Se este morrer no meio, ela volta sozinha depois disso.
   */
  async reservar(
    { id, tentativas }: EntregaPendente,
    ate: Date,
  ): Promise<boolean> {
    const { count } = await this.prisma.webhookEntrega.updateMany({
      where: { id, status: 'PENDENTE', tentativas },
      data: { tentativas: tentativas + 1, proximaTentativaEm: ate },
    });
    return count === 1;
  }

  concluir(id: number, data: Prisma.WebhookEntregaUpdateInput) {
    return this.prisma.webhookEntrega.update({ where: { id }, data });
  }
}

/** `tentativas` identifica a vez: mensagem repetida na fila não envia de novo. */
export type EntregaPendente = Pick<WebhookEntrega, 'id' | 'tentativas'>;
