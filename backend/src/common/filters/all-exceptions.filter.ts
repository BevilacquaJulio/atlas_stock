import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ZodValidationException } from 'nestjs-zod';
import type { Request, Response } from 'express';
import type { ZodError } from 'zod';
import { Prisma } from '../../../generated/prisma/client';

interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/** Erros do banco que são do pedido, não do servidor. */
const ERROS_DO_BANCO: Record<string, [HttpStatus, string]> = {
  P2000: [HttpStatus.BAD_REQUEST, 'Um dos valores é longo demais.'],
  P2020: [HttpStatus.BAD_REQUEST, 'Um dos valores está fora do limite.'],
  P2002: [HttpStatus.CONFLICT, 'Já existe um registro com estes dados.'],
  P2003: [
    HttpStatus.CONFLICT,
    'Um registro relacionado não existe ou ainda está em uso.',
  ],
  P2025: [HttpStatus.NOT_FOUND, 'Registro não encontrado.'],
  P2034: [
    HttpStatus.CONFLICT,
    'Outra operação alterou os mesmos dados. Tente novamente.',
  ],
};

function erroDoBanco(
  exception: unknown,
): [HttpStatus, string] | undefined {
  if (!(exception instanceof Prisma.PrismaClientKnownRequestError)) return;
  // Consulta SQL direta (as travas FOR UPDATE) chega como P2010, com a causa no meta.
  const meta = exception.meta as
    | { driverAdapterError?: { cause?: { kind?: string } } }
    | undefined;
  const conflito =
    meta?.driverAdapterError?.cause?.kind === 'TransactionWriteConflict';
  return ERROS_DO_BANCO[conflito ? 'P2034' : exception.code];
}

/**
 * Filtro global de exceções. Padroniza toda resposta de erro no formato:
 *   { error: { code, message, details? } }
 * Nunca expõe stack trace ou detalhes internos ao cliente.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const { status, body } = this.buildError(exception);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.url} -> ${status}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(status).json(body);
  }

  private buildError(exception: unknown): {
    status: number;
    body: ErrorEnvelope;
  } {
    // Erros de validação Zod (nestjs-zod) -> 422 com detalhes dos campos
    if (exception instanceof ZodValidationException) {
      const zodError = exception.getZodError() as ZodError;
      return {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        body: {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Dados inválidos.',
            details: zodError.issues,
          },
        },
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const res = exception.getResponse();
      const message =
        typeof res === 'string'
          ? res
          : ((res as Record<string, unknown>)?.message as string) ??
            exception.message;
      return {
        status,
        body: {
          error: {
            code: this.codeFromStatus(status),
            message: Array.isArray(message) ? message.join('; ') : message,
          },
        },
      };
    }

    const doBanco = erroDoBanco(exception);
    if (doBanco) {
      const [status, message] = doBanco;
      return {
        status,
        body: { error: { code: this.codeFromStatus(status), message } },
      };
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Erro interno do servidor.',
        },
      },
    };
  }

  private codeFromStatus(status: number): string {
    const map: Record<number, string> = {
      [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
      [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
      [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
      [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
      [HttpStatus.CONFLICT]: 'CONFLICT',
      [HttpStatus.UNPROCESSABLE_ENTITY]: 'VALIDATION_ERROR',
    };
    return map[status] ?? 'ERROR';
  }
}
