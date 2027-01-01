import { describe, it, expect } from 'vitest';
import { createUsuarioSchema } from './create-usuario.dto';

describe('createUsuarioSchema', () => {
  const valida = (senha: string) =>
    createUsuarioSchema.safeParse({ nome: 'Ana', email: 'a@b.com', senha })
      .success;

  it('exige senha com pelo menos 12 caracteres', () => {
    expect(valida('a'.repeat(11))).toBe(false);
    expect(valida('a'.repeat(12))).toBe(true);
  });
});
