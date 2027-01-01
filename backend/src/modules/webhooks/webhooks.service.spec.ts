import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { WebhooksService } from './webhooks.service';
import type { WebhooksRepository } from './webhooks.repository';
import { decifrar } from './segredo';

const MESTRE = 'segredo-mestre-de-teste';

describe('WebhooksService', () => {
  const repo = { createDestino: vi.fn(), reabrirEntrega: vi.fn() };
  const service = new WebhooksService(
    repo as unknown as WebhooksRepository,
    { getOrThrow: () => MESTRE } as unknown as ConfigService,
  );
  beforeEach(() => vi.resetAllMocks());

  it('devolve o segredo uma vez e grava só a versão cifrada', async () => {
    repo.createDestino.mockResolvedValue({ id: 1 });
    const { segredo } = await service.createDestino('https://exemplo.com');
    const [, cifrado] = repo.createDestino.mock.calls[0] as [string, string];
    expect(cifrado).not.toContain(segredo);
    expect(decifrar(cifrado, MESTRE)).toBe(segredo);
  });

  it('recusa destino interno sem gravar', async () => {
    await expect(
      service.createDestino('https://192.168.0.10'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.createDestino).not.toHaveBeenCalled();
  });

  it('só reenvia o que falhou', async () => {
    repo.reabrirEntrega.mockResolvedValue(false);
    await expect(service.reenviar(1)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
