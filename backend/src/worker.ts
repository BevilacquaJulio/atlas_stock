import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { Logger as NestLogger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { EntregasService } from './modules/webhooks/entregas.service';
import { FilaService } from './modules/webhooks/fila.service';

const INTERVALO_MS = 5_000;
/** O healthcheck do compose confere a idade deste arquivo. */
const SINAL_DE_VIDA = join(tmpdir(), 'atlas-worker');

/** Processo que entrega os webhooks. Mesma imagem da API, sem porta aberta. */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  const logger = new NestLogger('Worker');
  const entregas = app.get(EntregasService, { strict: false });
  // Sem RabbitMQ configurado, o próprio ciclo entrega.
  const fila = app.get(ConfigService).get<string>('RABBITMQ_URL')
    ? app.get(FilaService, { strict: false })
    : null;

  const parada = new AbortController();
  for (const sinal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(sinal, () => parada.abort());
  }

  logger.log('Worker de webhooks iniciado.');
  while (!parada.signal.aborted) {
    try {
      const pendentes = await entregas.pendentes();
      // Antes do envio: RabbitMQ fora do ar não pode reprovar um deploy da API.
      writeFileSync(SINAL_DE_VIDA, '');
      if (fila) await fila.publicar(pendentes);
      else await Promise.all(pendentes.map((e) => entregas.entregar(e)));
    } catch (error) {
      logger.error(error, 'Ciclo de entregas falhou');
    }
    await esperar(INTERVALO_MS, undefined, { signal: parada.signal }).catch(
      () => undefined,
    );
  }
  await app.close();
}

void bootstrap();
