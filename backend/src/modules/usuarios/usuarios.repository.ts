import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { Cargo, Prisma } from '../../../generated/prisma/client';

/** Campos seguros de usuário — NUNCA inclui `senha`. */
export const usuarioSelect = {
  id: true,
  nome: true,
  email: true,
  cargo: true,
  ativo: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UsuarioSelect;

@Injectable()
export class UsuariosRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Inclui a senha (hash) — uso restrito à autenticação. */
  findByEmailWithSenha(email: string) {
    return this.prisma.usuario.findUnique({ where: { email } });
  }

  findByEmail(email: string) {
    return this.prisma.usuario.findUnique({
      where: { email },
      select: usuarioSelect,
    });
  }

  findById(id: number) {
    return this.prisma.usuario.findUnique({
      where: { id },
      select: usuarioSelect,
    });
  }

  create(data: {
    nome: string;
    email: string;
    senha: string;
    cargo: Cargo;
  }) {
    return this.prisma.usuario.create({ data, select: usuarioSelect });
  }

  /**
   * Atualiza e encerra as sessões na mesma transação. `null` = a mudança
   * deixaria o sistema sem administrador ativo.
   */
  update(id: number, data: Prisma.UsuarioUpdateInput) {
    return this.prisma.$transaction(async (tx) => {
      if (data.ativo === false || (data.cargo && data.cargo !== 'ADMINISTRADOR')) {
        // Trava os administradores: sem isso, dois deles se removem ao mesmo tempo.
        const admins = await tx.$queryRaw<{ id: number }[]>`
          SELECT id FROM usuarios
          WHERE cargo = 'ADMINISTRADOR' AND ativo = TRUE FOR UPDATE`;
        if (admins.length === 1 && admins[0].id === id) return null;
      }
      // Apaga em vez de revogar: token revogado reapresentado conta como roubo e
      // derrubaria também a sessão que o usuário abrir depois da mudança.
      await tx.refreshToken.deleteMany({ where: { usuarioId: id } });
      return tx.usuario.update({ where: { id }, data, select: usuarioSelect });
    });
  }

  async list() {
    return this.prisma.usuario.findMany({
      select: usuarioSelect,
      orderBy: { nome: 'asc' },
    });
  }
}
