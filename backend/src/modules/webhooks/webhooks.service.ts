import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WebhooksRepository } from './webhooks.repository';
import { problemaNaUrl } from './envio';
import { cifrar, gerarSegredo } from './segredo';
import {
  buildPaginated,
  type PaginationParams,
} from '../../common/dto/pagination.dto';

@Injectable()
export class WebhooksService {
  constructor(
    private readonly repo: WebhooksRepository,
    private readonly config: ConfigService,
  ) {}

  listDestinos() {
    return this.repo.listDestinos();
  }

  /** O segredo só existe em claro nesta resposta; no banco fica cifrado. */
  async createDestino(url: string) {
    const problema = problemaNaUrl(url);
    if (problema) throw new BadRequestException(problema);

    const segredo = gerarSegredo();
    const destino = await this.repo.createDestino(
      url,
      cifrar(segredo, this.config.getOrThrow<string>('JWT_REFRESH_SECRET')),
    );
    return { ...destino, segredo };
  }

  async updateDestino(id: number, ativo: boolean) {
    if (!(await this.repo.findDestino(id))) {
      throw new NotFoundException('Destino não encontrado.');
    }
    return this.repo.updateDestino(id, ativo);
  }

  async listEntregas({ page, limit }: PaginationParams) {
    const { data, total } = await this.repo.findEntregas(
      (page - 1) * limit,
      limit,
    );
    return buildPaginated(data, total, { page, limit });
  }

  async reenviar(id: number): Promise<void> {
    if (!(await this.repo.reabrirEntrega(id))) {
      throw new BadRequestException(
        'Somente entregas que falharam podem ser reenviadas.',
      );
    }
  }
}
