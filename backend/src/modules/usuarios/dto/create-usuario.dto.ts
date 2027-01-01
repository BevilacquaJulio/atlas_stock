import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const createUsuarioSchema = z.object({
  nome: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(180),
  senha: z.string().min(12).max(72),
  cargo: z.enum(['ADMINISTRADOR', 'GERENTE', 'OPERADOR']).default('OPERADOR'),
});

export const updateUsuarioSchema = z
  .object({
    cargo: createUsuarioSchema.shape.cargo.removeDefault(),
    ativo: z.boolean(),
    senha: createUsuarioSchema.shape.senha,
  })
  .partial()
  .refine((v) => Object.values(v).some((campo) => campo !== undefined), {
    message: 'Informe cargo, status ou senha.',
  });

export type CreateUsuarioInput = z.infer<typeof createUsuarioSchema>;

export type UpdateUsuarioInput = z.infer<typeof updateUsuarioSchema>;

export class CreateUsuarioDto extends createZodDto(createUsuarioSchema) {}
export class UpdateUsuarioDto extends createZodDto(updateUsuarioSchema) {}
