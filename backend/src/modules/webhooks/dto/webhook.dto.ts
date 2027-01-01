import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class CreateWebhookDestinoDto extends createZodDto(
  z.object({ url: z.string().trim().max(500) }),
) {}

export class UpdateWebhookDestinoDto extends createZodDto(
  z.object({ ativo: z.boolean() }),
) {}
