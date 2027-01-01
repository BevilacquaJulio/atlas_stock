import { PROJETO_STATUS_LABEL, type ProjetoStatus } from '../projetos/projetos.types';

export interface WebhookDestino {
  id: number;
  url: string;
  ativo: boolean;
  createdAt: string;
}

/** O segredo só vem nesta resposta; a API não o devolve de novo. */
export interface WebhookDestinoCriado extends WebhookDestino {
  segredo: string;
}

export type EntregaStatus = 'PENDENTE' | 'ENTREGUE' | 'FALHOU';

type WebhookEvento =
  | {
      tipo: 'projeto.status_alterado';
      dados: {
        projetoId: number;
        statusAnterior: ProjetoStatus;
        statusNovo: ProjetoStatus;
      };
    }
  | { tipo: 'compra.confirmada'; dados: { compraId: number } };

export interface WebhookEntrega {
  id: number;
  status: EntregaStatus;
  tentativas: number;
  proximaTentativaEm: string;
  erro: string | null;
  entregueEm: string | null;
  createdAt: string;
  evento: WebhookEvento;
  destino: Pick<WebhookDestino, 'id' | 'url' | 'ativo'>;
}

export function descreverEvento(evento: WebhookEvento): string {
  if (evento.tipo === 'compra.confirmada') {
    return `Compra #${evento.dados.compraId} confirmada`;
  }
  const { projetoId, statusAnterior, statusNovo } = evento.dados;
  return `Projeto #${projetoId}: ${PROJETO_STATUS_LABEL[statusAnterior]} → ${PROJETO_STATUS_LABEL[statusNovo]}`;
}
