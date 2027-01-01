import { describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { AllExceptionsFilter } from './all-exceptions.filter';

const responder = (erro: unknown) => {
  const json = vi.fn();
  const status = vi.fn((_codigo: number) => ({ json }));
  new AllExceptionsFilter().catch(erro, {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method: 'POST', url: '/teste' }),
    }),
  } as unknown as ArgumentsHost);
  const [corpo] = json.mock.calls[0] as [{ error: { message: string } }];
  return { status: status.mock.calls[0][0], mensagem: corpo.error.message };
};
const erroPrisma = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('SELECT segredo FROM tabela', {
    code,
    clientVersion: 'teste',
    meta,
  });

describe('AllExceptionsFilter com erros do banco', () => {
  it.each([
    ['P2000', 400],
    ['P2002', 409],
    ['P2003', 409],
    ['P2025', 404],
    ['P2034', 409],
    ['P2021', 500],
  ])('%s vira %i, sem expor a consulta', (code, esperado) => {
    const { status, mensagem } = responder(erroPrisma(code));
    expect(status).toBe(esperado);
    expect(mensagem).not.toContain('SELECT');
  });

  it('conflito numa consulta SQL direta vira 409; outro erro dela segue 500', () => {
    const causa = (kind: string) =>
      erroPrisma('P2010', { driverAdapterError: { cause: { kind } } });
    expect(responder(causa('TransactionWriteConflict')).status).toBe(409);
    expect(responder(causa('mysql')).status).toBe(500);
  });
});
