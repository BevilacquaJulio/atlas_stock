import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  WebhooksRepository,
  type EntregaPendente,
} from './webhooks.repository';
import { enviar } from './envio';
import { assinar, decifrar } from './segredo';

/** Espera depois de cada falha: 1 min, 5 min, 30 min, 2 h e 12 h. */
const ESPERAS_MIN = [1, 5, 30, 120, 720];
const LOTE = 20;
/** Bem maior que o tempo limite de um envio. */
const RESERVA_MS = 60_000;

const daquiA = (ms: number) => new Date(Date.now() + ms);

/** Usado só pelo worker (src/worker.ts); a API apenas grava os eventos. */
@Injectable()
export class EntregasService {
  private readonly logger = new Logger(EntregasService.name);

  constructor(
    private readonly repo: WebhooksRepository,
    private readonly config: ConfigService,
  ) {}

  async processarPendentes(): Promise<void> {
    const pendentes = await this.repo.findPendentes(LOTE);
    await Promise.all(pendentes.map((entrega) => this.entregar(entrega)));
  }

  private async entregar(entrega: EntregaPendente): Promise<void> {
    if (!(await this.repo.reservar(entrega, daquiA(RESERVA_MS)))) return;

    const erro = await this.tentar(entrega);
    if (!erro) {
      await this.repo.concluir(entrega.id, {
        status: 'ENTREGUE',
        erro: null,
        entregueEm: new Date(),
      });
      return;
    }

    const espera = ESPERAS_MIN[entrega.tentativas];
    // Sem a URL: ela pode trazer um token do serviço de destino.
    this.logger.warn(
      `Entrega ${entrega.id}, tentativa ${entrega.tentativas + 1}: ${erro}`,
    );
    await this.repo.concluir(entrega.id, {
      status: espera ? 'PENDENTE' : 'FALHOU',
      erro: erro.slice(0, 200),
      ...(espera && { proximaTentativaEm: daquiA(espera * 60_000) }),
    });
  }

  /** Motivo da falha, ou `null` se o destino respondeu 2xx. */
  private async tentar({
    evento,
    destino,
  }: EntregaPendente): Promise<string | null> {
    try {
      const segredo = decifrar(
        destino.segredoCifrado,
        this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      );
      const corpo = JSON.stringify({
        id: evento.id,
        tipo: evento.tipo,
        criadoEm: evento.createdAt,
        dados: evento.dados,
      });
      const timestamp = Math.floor(Date.now() / 1000);
      const status = await enviar(
        destino.url,
        {
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(corpo)),
          'user-agent': 'AtlasStock-Webhooks/1',
          'webhook-id': evento.id,
          'webhook-timestamp': String(timestamp),
          'webhook-signature': assinar(segredo, evento.id, timestamp, corpo),
        },
        corpo,
      );
      return status >= 200 && status < 300
        ? null
        : `O destino respondeu HTTP ${status}.`;
    } catch (error) {
      if (!(error instanceof Error)) return 'Falha desconhecida.';
      return error.name === 'AbortError' || error.name === 'TimeoutError'
        ? 'O destino não respondeu em 5 segundos.'
        : error.message || (error as NodeJS.ErrnoException).code || error.name;
    }
  }
}
