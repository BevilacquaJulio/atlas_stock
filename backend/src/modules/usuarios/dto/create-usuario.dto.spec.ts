import { describe, it, expect } from 'vitest';
import { createUsuarioSchema, updateUsuarioSchema } from './create-usuario.dto';

describe('createUsuarioSchema', () => {
  const valida = (senha: string) =>
    createUsuarioSchema.safeParse({ nome: 'Ana', email: 'a@b.com', senha })
      .success;

  it('exige senha com pelo menos 12 caracteres', () => {
    expect(valida('a'.repeat(11))).toBe(false);
    expect(valida('a'.repeat(12))).toBe(true);
  });
});

describe('updateUsuarioSchema', () => {
  it('não inventa cargo e recusa alteração vazia ou senha curta', () => {
    expect(updateUsuarioSchema.parse({ ativo: false })).toEqual({
      ativo: false,
    });
    expect(updateUsuarioSchema.safeParse({}).success).toBe(false);
    expect(updateUsuarioSchema.safeParse({ senha: 'curta' }).success).toBe(
      false,
    );
  });
});
