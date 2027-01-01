import { Injectable } from '@nestjs/common';
import { DashboardRepository } from './dashboard.repository';
import type { Cargo } from '../../../generated/prisma/client';

@Injectable()
export class DashboardService {
  constructor(private readonly repo: DashboardRepository) {}

  /** Totais e alerta de despesas só vão para gerente e administrador. */
  async getOverview(cargo: Cargo) {
    const [
      { despesasAPagar, receitasAReceber, ...contagens },
      projetosRecentes,
    ] = await Promise.all([
      this.repo.getCounts(),
      this.repo.recentProjetos(),
    ]);
    const verTotais = cargo === 'ADMINISTRADOR' || cargo === 'GERENTE';

    return {
      contagens: {
        ...contagens,
        ...(verTotais ? { despesasAPagar, receitasAReceber } : {}),
      },
      projetosRecentes,
      alertas: [
        ...(contagens.comprasAPagar > 0
          ? [
              {
                tipo: 'compras',
                mensagem: `${contagens.comprasAPagar} compra(s) aguardando pagamento`,
                severidade: 'warning' as const,
              },
            ]
          : []),
        ...(verTotais && despesasAPagar.quantidade > 0
          ? [
              {
                tipo: 'despesas',
                mensagem: `${despesasAPagar.quantidade} despesa(s) a pagar`,
                severidade: 'warning' as const,
              },
            ]
          : []),
        ...(contagens.produtosEstoqueBaixo.length > 0
          ? [
              {
                tipo: 'estoque',
                mensagem: `${contagens.produtosEstoqueBaixo.length} produto(s) com estoque baixo`,
                severidade: 'info' as const,
              },
            ]
          : []),
      ],
    };
  }
}
