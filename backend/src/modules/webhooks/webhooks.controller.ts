import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { WebhooksService } from './webhooks.service';
import {
  CreateWebhookDestinoDto,
  UpdateWebhookDestinoDto,
} from './dto/webhook.dto';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { Roles } from '../../common/decorators/roles.decorator';

@ApiTags('webhooks')
@ApiBearerAuth()
@Roles('ADMINISTRADOR')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly service: WebhooksService) {}

  @Get('destinos')
  listDestinos() {
    return this.service.listDestinos();
  }

  @Post('destinos')
  createDestino(@Body() dto: CreateWebhookDestinoDto) {
    return this.service.createDestino(dto.url);
  }

  @Patch('destinos/:id')
  updateDestino(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateWebhookDestinoDto,
  ) {
    return this.service.updateDestino(id, dto.ativo);
  }

  @Get('entregas')
  listEntregas(@Query() query: PaginationQueryDto) {
    return this.service.listEntregas(query);
  }

  @Post('entregas/:id/reenviar')
  @HttpCode(HttpStatus.NO_CONTENT)
  reenviar(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.service.reenviar(id);
  }
}
