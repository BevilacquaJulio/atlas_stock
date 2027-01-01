import { describe, it, expect } from 'vitest';
import { DashboardService } from './dashboard.service';
import type { DashboardRepository } from './dashboard.repository';

const service = new DashboardService({
  getCounts: () =>
    Promise.resolve({
      clientes: 3,
      comprasAPagar: 0,
      despesasAPagar: { quantidade: 2, total: 500 },
      receitasAReceber: { quantidade: 1, total: 900 },
      produtosEstoqueBaixo: [],
    }),
  recentProjetos: () => Promise.resolve([]),
} as unknown as DashboardRepository);

describe('DashboardService.getOverview', () => {
  it('operador não recebe totais nem alerta de despesas', async () => {
    const { contagens, alertas } = await service.getOverview('OPERADOR');
    expect(contagens.clientes).toBe(3);
    expect(contagens).not.toHaveProperty('despesasAPagar');
    expect(contagens).not.toHaveProperty('receitasAReceber');
    expect(alertas).toEqual([]);
  });

  it('gerente e administrador recebem os totais', async () => {
    for (const cargo of ['GERENTE', 'ADMINISTRADOR'] as const) {
      const { contagens, alertas } = await service.getOverview(cargo);
      expect(contagens.despesasAPagar?.total).toBe(500);
      expect(contagens.receitasAReceber?.total).toBe(900);
      expect(alertas).toHaveLength(1);
    }
  });
});
