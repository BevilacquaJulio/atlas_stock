import { z } from 'zod';

/** `z.coerce.date()` com entrada descrita: sem ela, gerar a documentação impede a API de subir. */
export const dataSchema = z
  .unknown()
  .meta({ type: 'string', format: 'date-time' })
  .pipe(z.coerce.date());
