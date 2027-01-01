import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { UsuariosRepository } from '../../modules/usuarios/usuarios.repository';
import type { JwtAccessPayload } from '../types/authenticated-user';

/**
 * Guard global de autenticação. Valida o Bearer access token e anexa o
 * usuário à request. Cargo e status vêm do banco, não do token: desativar ou
 * rebaixar alguém vale na hora. Rotas com @Public() são liberadas.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly reflector: Reflector,
    private readonly usuarios: UsuariosRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(request);
    if (!token) {
      throw new UnauthorizedException('Token de acesso ausente.');
    }

    let payload: JwtAccessPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtAccessPayload>(token, {
        secret: this.config.get<string>('JWT_ACCESS_SECRET'),
      });
      // O desbloqueio do financeiro usa o mesmo segredo, mas não é login.
      if (payload.purpose) throw new UnauthorizedException();
    } catch {
      throw new UnauthorizedException('Token de acesso inválido ou expirado.');
    }

    // Fora do try: banco fora do ar é 500, não sessão inválida.
    const usuario = await this.usuarios.findById(payload.sub);
    if (!usuario?.ativo) {
      throw new UnauthorizedException('Usuário indisponível.');
    }
    request.user = {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
      cargo: usuario.cargo,
    };
    return true;
  }

  private extractToken(request: Request): string | undefined {
    const header = request.headers.authorization;
    if (!header) return undefined;
    const [type, token] = header.split(' ');
    return type === 'Bearer' ? token : undefined;
  }
}
