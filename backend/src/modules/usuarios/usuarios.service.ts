import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { UsuariosRepository } from './usuarios.repository';
import type { UpdateUsuarioInput } from './dto/create-usuario.dto';
import type { Cargo } from '../../../generated/prisma/client';

const BCRYPT_COST = 10;

@Injectable()
export class UsuariosService {
  constructor(private readonly repo: UsuariosRepository) {}

  list() {
    return this.repo.list();
  }

  async create(data: {
    nome: string;
    email: string;
    senha: string;
    cargo: Cargo;
  }) {
    const existing = await this.repo.findByEmail(data.email);
    if (existing) {
      throw new ConflictException('Já existe um usuário com este e-mail.');
    }
    const senhaHash = await bcrypt.hash(data.senha, BCRYPT_COST);
    return this.repo.create({ ...data, senha: senhaHash });
  }

  /** Altera cargo, status ou senha e encerra as sessões abertas do usuário. */
  async update(id: number, input: UpdateUsuarioInput) {
    if (!(await this.repo.findById(id))) {
      throw new NotFoundException('Usuário não encontrado.');
    }
    const atualizado = await this.repo.update(id, {
      ...input,
      senha: input.senha && (await bcrypt.hash(input.senha, BCRYPT_COST)),
    });
    if (!atualizado) {
      throw new BadRequestException(
        'O sistema precisa de pelo menos um administrador ativo.',
      );
    }
    return atualizado;
  }
}
