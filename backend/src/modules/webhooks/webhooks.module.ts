import { Module } from '@nestjs/common';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';
import { WebhooksRepository } from './webhooks.repository';
import { EntregasService } from './entregas.service';
import { FilaService } from './fila.service';

@Module({
  controllers: [WebhooksController],
  providers: [WebhooksService, WebhooksRepository, EntregasService, FilaService],
})
export class WebhooksModule {}
