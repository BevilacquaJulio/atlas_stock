import { EventEmitter } from 'node:events';
import { setImmediate as proximoCiclo } from 'node:timers/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { connect } from 'amqplib';
import { FilaService } from './fila.service';
import type { EntregasService } from './entregas.service';

vi.mock('amqplib', () => ({ connect: vi.fn() }));

const pedido = { id: 9, tentativas: 0 };
const mensagem = (corpo: string) => ({ content: Buffer.from(corpo) });

describe('FilaService', () => {
  let entregas: Record<'entregar' | 'adiar', ReturnType<typeof vi.fn>>;
  let canal: ReturnType<typeof novoCanal>;
  let service: FilaService;
  let conexao: EventEmitter;

  const novoCanal = () =>
    Object.assign(new EventEmitter(), {
      assertQueue: vi.fn(),
      prefetch: vi.fn(),
      consume: vi.fn(),
      sendToQueue: vi.fn(),
      waitForConfirms: vi.fn(() => Promise.resolve()),
      ack: vi.fn(),
      nack: vi.fn(),
      close: vi.fn(),
    });
  const receber = async (msg: unknown) => {
    const [, aoReceber] = canal.consume.mock.calls[0] as [
      string,
      (m: unknown) => void,
    ];
    aoReceber(msg);
    await proximoCiclo();
  };

  beforeEach(() => {
    vi.resetAllMocks();
    entregas = { entregar: vi.fn(), adiar: vi.fn() };
    canal = novoCanal();
    vi.mocked(connect).mockImplementation(() => {
      conexao = Object.assign(new EventEmitter(), {
        createConfirmChannel: () => Promise.resolve(canal),
        close: vi.fn(() => Promise.resolve()),
      });
      return Promise.resolve(conexao as never);
    });
    service = new FilaService(
      entregas as unknown as EntregasService,
      { getOrThrow: () => 'amqp://teste' } as unknown as ConfigService,
    );
  });

  it('só adia no banco o que o RabbitMQ confirmou', async () => {
    await service.publicar([pedido]);
    expect(canal.sendToQueue).toHaveBeenCalledWith(
      'webhooks.entregas',
      Buffer.from(JSON.stringify(pedido)),
      { persistent: true },
    );
    expect(entregas.adiar).toHaveBeenCalledTimes(1);

    canal.waitForConfirms.mockRejectedValue(new Error('channel closed'));
    await expect(service.publicar([pedido])).rejects.toThrow();
    expect(entregas.adiar).toHaveBeenCalledTimes(1);
  });

  it('confirma a mensagem só depois de registrar a entrega', async () => {
    await service.publicar([]);
    entregas.entregar.mockImplementation(() => {
      expect(canal.ack).not.toHaveBeenCalled();
      return Promise.resolve();
    });
    await receber(mensagem(JSON.stringify(pedido)));
    expect(entregas.entregar).toHaveBeenCalledWith(pedido);
    expect(canal.ack).toHaveBeenCalledTimes(1);
  });

  it.each(['não é JSON', JSON.stringify(pedido)])(
    'mensagem que não dá para processar vai para a fila de falhas: %s',
    async (corpo) => {
      await service.publicar([]);
      entregas.entregar.mockRejectedValue(new Error('banco fora do ar'));
      await receber(mensagem(corpo));
      expect(canal.nack).toHaveBeenCalledWith(expect.anything(), false, false);
      expect(canal.ack).not.toHaveBeenCalled();
    },
  );

  it('RabbitMQ que para de confirmar não prende o worker', async () => {
    await service.publicar([]);
    entregas.adiar.mockClear();
    vi.useFakeTimers();
    try {
      canal.waitForConfirms.mockReturnValue(new Promise(() => undefined));
      const espera = expect(service.publicar([pedido])).rejects.toThrow(
        'não confirmou',
      );
      await vi.advanceTimersByTimeAsync(10_000);
      await espera;
    } finally {
      vi.useRealTimers();
    }
    expect(entregas.adiar).not.toHaveBeenCalled();

    // Enquanto durar, não empilha mensagens; quando passa, volta a publicar.
    conexao.emit('blocked');
    canal.sendToQueue.mockClear();
    await expect(service.publicar([pedido])).rejects.toThrow('sem memória');
    expect(canal.sendToQueue).not.toHaveBeenCalled();
    conexao.emit('unblocked');
    canal.waitForConfirms.mockResolvedValue(undefined);
    await service.publicar([pedido]);
    expect(entregas.adiar).toHaveBeenCalledTimes(1);
  });

  it('reconecta no ciclo seguinte quando o canal cai', async () => {
    await service.publicar([]);
    await service.publicar([]);
    expect(connect).toHaveBeenCalledTimes(1);
    canal.emit('close');
    await service.publicar([]);
    expect(connect).toHaveBeenCalledTimes(2);
  });
});
