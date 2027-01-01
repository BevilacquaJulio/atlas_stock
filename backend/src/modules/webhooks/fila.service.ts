import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  connect,
  type ChannelModel,
  type ConfirmChannel,
  type ConsumeMessage,
} from 'amqplib';
import { EntregasService, LOTE } from './entregas.service';
import type { EntregaPendente } from './webhooks.repository';

const FILA = 'webhooks.entregas';
const FILA_FALHAS = 'webhooks.entregas.falhas';
const CONFIRMACAO_MS = 10_000;

/**
 * Distribui as entregas pelo RabbitMQ. O MySQL continua dono do estado: se a
 * fila cair ou perder mensagens, a entrega segue pendente e é publicada de novo.
 */
@Injectable()
export class FilaService implements OnModuleDestroy {
  private readonly logger = new Logger(FilaService.name);
  private conexao: ChannelModel | null = null;
  private canal: ConfirmChannel | null = null;
  private bloqueado = false;

  constructor(
    private readonly entregas: EntregasService,
    private readonly config: ConfigService,
  ) {}

  /** Chamado a cada ciclo do worker, mesmo sem entregas: é o que reconecta. */
  async publicar(pendentes: EntregaPendente[]): Promise<void> {
    const canal = this.canal ?? (await this.conectar());
    if (this.bloqueado) throw new Error('RabbitMQ sem memória ou disco.');
    for (const { id, tentativas } of pendentes) {
      canal.sendToQueue(FILA, Buffer.from(JSON.stringify({ id, tentativas })), {
        persistent: true,
      });
    }
    await this.confirmar(canal);
    await this.entregas.adiar(pendentes);
  }

  async onModuleDestroy(): Promise<void> {
    await this.conexao?.close().catch(() => undefined);
  }

  /** Sem memória ou disco, o RabbitMQ não cai nem confirma: sem limite, o worker pararia aqui. */
  private async confirmar(canal: ConfirmChannel): Promise<void> {
    let limite: NodeJS.Timeout | undefined;
    const estouro = new Promise<never>((_, reject) => {
      limite = setTimeout(
        () => reject(new Error('RabbitMQ não confirmou a tempo.')),
        CONFIRMACAO_MS,
      );
    });
    try {
      await Promise.race([canal.waitForConfirms(), estouro]);
    } finally {
      clearTimeout(limite);
    }
  }

  private async conectar(): Promise<ConfirmChannel> {
    const conexao = await connect(
      this.config.getOrThrow<string>('RABBITMQ_URL'),
      { timeout: 5_000 },
    );
    // Sem ouvinte de erro, a queda do RabbitMQ encerraria o processo.
    conexao.on('error', (error) => this.logger.error(error));
    conexao.on('close', () => {
      this.conexao = null;
      this.canal = null;
    });
    this.bloqueado = false;
    conexao.on('blocked', () => (this.bloqueado = true));
    conexao.on('unblocked', () => (this.bloqueado = false));
    this.conexao = conexao;

    const canal = await conexao.createConfirmChannel();
    canal.on('error', (error) => this.logger.error(error));
    canal.on('close', () => {
      this.canal = null;
      conexao.close().catch(() => undefined);
    });
    await canal.assertQueue(FILA_FALHAS, { durable: true, maxLength: 1_000 });
    await canal.assertQueue(FILA, {
      durable: true,
      deadLetterExchange: '',
      deadLetterRoutingKey: FILA_FALHAS,
    });
    await canal.prefetch(LOTE);
    await canal.consume(FILA, (mensagem) => void this.receber(canal, mensagem));
    this.logger.log('Conectado ao RabbitMQ.');
    return (this.canal = canal);
  }

  private async receber(
    canal: ConfirmChannel,
    mensagem: ConsumeMessage | null,
  ): Promise<void> {
    try {
      // `null` = o servidor cancelou o consumo; fechar faz o ciclo reconectar.
      if (!mensagem) return await canal.close();
      const ok = await this.processar(mensagem);
      if (ok) canal.ack(mensagem);
      else canal.nack(mensagem, false, false);
    } catch (error) {
      // O canal caiu: o RabbitMQ reentrega, e a reserva no banco evita repetir.
      this.logger.warn(error);
    }
  }

  /** `false` manda a mensagem para a fila de falhas; o banco a publica de novo. */
  private async processar(mensagem: ConsumeMessage): Promise<boolean> {
    try {
      await this.entregas.entregar(
        JSON.parse(mensagem.content.toString()) as EntregaPendente,
      );
      return true;
    } catch (error) {
      this.logger.error(error);
      return false;
    }
  }
}
