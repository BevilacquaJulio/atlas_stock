import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { EntregasService } from './entregas.service';
import type { WebhooksRepository } from './webhooks.repository';
import { assinar, cifrar } from './segredo';
import { enviar } from './envio';

vi.mock('./envio', () => ({ enviar: vi.fn() }));

const MESTRE = 'segredo-mestre-de-teste';
const SEGREDO = 'whsec_c2VncmVkby1kZS10ZXN0ZQ==';
const AGORA = new Date('2027-01-01T12:00:00Z');

describe('EntregasService', () => {
  const repo = {
    findPendentes: vi.fn(),
    reservar: vi.fn(),
    concluir: vi.fn(),
  };
  const service = new EntregasService(
    repo as unknown as WebhooksRepository,
    { getOrThrow: () => MESTRE } as unknown as ConfigService,
  );
  const processar = async (tentativas = 0) => {
    repo.findPendentes.mockResolvedValue([
      {
        id: 9,
        tentativas,
        evento: {
          id: 'evt-1',
          tipo: 'compra.confirmada',
          dados: { compraId: 3 },
          createdAt: AGORA,
        },
        destino: {
          url: 'https://exemplo.com',
          segredoCifrado: cifrar(SEGREDO, MESTRE),
        },
      },
    ]);
    await service.processarPendentes();
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ now: AGORA });
    repo.reservar.mockResolvedValue(true);
  });

  it('envia corpo mínimo assinado e marca como entregue', async () => {
    vi.mocked(enviar).mockResolvedValue(204);
    await processar();

    const [url, headers, corpo] = vi.mocked(enviar).mock.calls[0];
    expect(url).toBe('https://exemplo.com');
    expect(JSON.parse(corpo)).toEqual({
      id: 'evt-1',
      tipo: 'compra.confirmada',
      criadoEm: AGORA.toISOString(),
      dados: { compraId: 3 },
    });
    expect(headers['webhook-signature']).toBe(
      assinar(SEGREDO, 'evt-1', AGORA.getTime() / 1000, corpo),
    );
    expect(repo.concluir).toHaveBeenCalledWith(9, {
      status: 'ENTREGUE',
      erro: null,
      entregueEm: AGORA,
    });
  });

  it('não envia se outro worker já reservou a entrega', async () => {
    repo.reservar.mockResolvedValue(false);
    await processar();
    expect(enviar).not.toHaveBeenCalled();
  });

  it.each([
    [0, 1],
    [1, 5],
    [2, 30],
    [3, 120],
    [4, 720],
  ])('após %i falhas anteriores, espera %i min', async (tentativas, minutos) => {
    vi.mocked(enviar).mockResolvedValue(500);
    await processar(tentativas);
    expect(repo.concluir).toHaveBeenCalledWith(9, {
      status: 'PENDENTE',
      erro: 'O destino respondeu HTTP 500.',
      proximaTentativaEm: new Date(AGORA.getTime() + minutos * 60_000),
    });
  });

  it('esgotadas as tentativas, marca como falha', async () => {
    vi.mocked(enviar).mockRejectedValue(new Error('connect ECONNREFUSED'));
    await processar(5);
    expect(repo.concluir).toHaveBeenCalledWith(9, {
      status: 'FALHOU',
      erro: 'connect ECONNREFUSED',
    });
  });
});
