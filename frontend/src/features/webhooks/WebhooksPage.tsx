import { useState, type FormEvent } from 'react';
import { getApiErrorMessage } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { PageHeader } from '../../components/PageHeader';
import { TableContainer } from '../../components/ListToolbar';
import { Pagination } from '../../components/Pagination';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { ModalFooter, ModalFormFooter } from '../../components/ModalFormFooter';
import { Alert, EmptyState, Spinner } from '../../components/feedback';
import { StatusBadge } from '../../components/StatusBadge';
import { TextField } from '../../components/form/TextField';
import { IconPlus } from '../../components/icons';
import {
  useCreateDestino,
  useDestinos,
  useEntregas,
  useReenviarEntrega,
  useUpdateDestino,
} from './webhooks.hooks';
import {
  descreverEvento,
  type EntregaStatus,
  type WebhookEntrega,
} from './webhooks.types';

const STATUS: Record<EntregaStatus, { label: string; badge: string }> = {
  PENDENTE: { label: 'Pendente', badge: 'badge--outline' },
  ENTREGUE: { label: 'Entregue', badge: 'badge--solid' },
  FALHOU: { label: 'Falhou', badge: 'badge--ghost' },
};

function situacao(entrega: WebhookEntrega): string {
  if (entrega.status === 'ENTREGUE') return formatDate(entrega.entregueEm!);
  if (entrega.status === 'FALHOU') return entrega.erro ?? '';
  if (!entrega.destino.ativo) return 'Pausada: o destino está inativo.';
  return entrega.erro
    ? `${entrega.erro} Nova tentativa em ${formatDate(entrega.proximaTentativaEm)}.`
    : 'Na fila de envio.';
}

const theadClass =
  'border-b border-[#e5e5e5] bg-[#fafafa] text-xs uppercase text-[#0a0a0a]/55';

export default function WebhooksPage() {
  const [modalOpen, setModalOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [segredo, setSegredo] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [page, setPage] = useState(1);

  const destinos = useDestinos();
  const entregas = useEntregas(page);
  const createMut = useCreateDestino();
  const updateMut = useUpdateDestino();
  const reenviarMut = useReenviarEntrega();
  const acaoErro = updateMut.error ?? reenviarMut.error;

  const openModal = () => {
    setUrl('');
    setSegredo(null);
    setCopiado(false);
    createMut.reset();
    setModalOpen(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    createMut.mutate(url, {
      onSuccess: (destino) => setSegredo(destino.segredo),
    });
  };

  const copiar = async () => {
    await navigator.clipboard.writeText(segredo!);
    setCopiado(true);
  };

  return (
    <>
      <PageHeader
        title="Webhooks"
        subtitle="Avisa outros sistemas quando um projeto muda de status ou uma compra é confirmada."
        action={
          <Button onClick={openModal}>
            <IconPlus width={18} height={18} />
            Novo destino
          </Button>
        }
      />

      {acaoErro && <Alert kind="error">{getApiErrorMessage(acaoErro)}</Alert>}

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-semibold text-[#0a0a0a]">Destinos</h2>
        {destinos.isLoading ? (
          <Spinner />
        ) : destinos.isError ? (
          <Alert kind="error">{getApiErrorMessage(destinos.error)}</Alert>
        ) : destinos.data?.length === 0 ? (
          <EmptyState
            title="Nenhum destino cadastrado"
            description="Sem destino ativo, nenhum aviso é gerado."
          />
        ) : (
          <TableContainer>
            <thead className={theadClass}>
              <tr>
                <th className="px-4 py-3">URL</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Criado em</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {destinos.data?.map((d) => (
                <tr key={d.id} className="border-b border-[#f0f0f0]">
                  <td className="px-4 py-3 font-medium break-all">{d.url}</td>
                  <td className="px-4 py-3">
                    <StatusBadge ativo={d.ativo} />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-[#0a0a0a]/70">
                    {formatDate(d.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`${d.ativo ? 'Desativar' : 'Ativar'} ${d.url}`}
                      disabled={updateMut.isPending}
                      onClick={() =>
                        updateMut.mutate({ id: d.id, ativo: !d.ativo })
                      }
                    >
                      {d.ativo ? 'Desativar' : 'Ativar'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableContainer>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold text-[#0a0a0a]">Entregas</h2>
        {entregas.isLoading ? (
          <Spinner />
        ) : entregas.isError ? (
          <Alert kind="error">{getApiErrorMessage(entregas.error)}</Alert>
        ) : entregas.data?.total === 0 ? (
          <EmptyState title="Nenhuma entrega ainda" />
        ) : (
          <>
            <TableContainer>
              <thead className={theadClass}>
                <tr>
                  <th className="px-4 py-3">Evento</th>
                  <th className="px-4 py-3">Destino</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Tentativas</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {entregas.data?.data.map((e) => (
                  <tr key={e.id} className="border-b border-[#f0f0f0]">
                    <td className="px-4 py-3">
                      <span className="font-medium">
                        {descreverEvento(e.evento)}
                      </span>
                      <span className="block text-xs text-[#0a0a0a]/55">
                        {formatDate(e.createdAt)}
                      </span>
                    </td>
                    <td className="px-4 py-3 break-all text-[#0a0a0a]/70">
                      {e.destino.url}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`badge ${STATUS[e.status].badge}`}>
                        {STATUS[e.status].label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#0a0a0a]/70">
                      {e.tentativas}
                    </td>
                    <td className="px-4 py-3 text-[#0a0a0a]/70">
                      {situacao(e)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {e.status === 'FALHOU' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={reenviarMut.isPending}
                          onClick={() => reenviarMut.mutate(e.id)}
                        >
                          Reenviar
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableContainer>
            {entregas.data && (
              <Pagination
                page={entregas.data.page}
                limit={entregas.data.limit}
                total={entregas.data.total}
                onPageChange={setPage}
              />
            )}
          </>
        )}
      </section>

      <Modal
        open={modalOpen}
        title={segredo ? 'Segredo do destino' : 'Novo destino'}
        onClose={() => setModalOpen(false)}
        footer={
          segredo ? (
            <ModalFooter>
              <Button variant="secondary" onClick={copiar}>
                {copiado ? 'Copiado' : 'Copiar segredo'}
              </Button>
              <Button onClick={() => setModalOpen(false)}>Já guardei</Button>
            </ModalFooter>
          ) : (
            <ModalFormFooter
              formId="webhook-form"
              onCancel={() => setModalOpen(false)}
              submitting={createMut.isPending}
            />
          )
        }
      >
        {segredo ? (
          <div className="flex flex-col gap-4">
            <Alert kind="info">
              Guarde agora: o segredo não será exibido de novo. O sistema que
              recebe os avisos precisa dele para conferir a assinatura.
            </Alert>
            <TextField label="Segredo" value={segredo} readOnly />
          </div>
        ) : (
          <form
            id="webhook-form"
            onSubmit={handleSubmit}
            className="flex flex-col gap-4"
          >
            {createMut.isError && (
              <Alert kind="error">{getApiErrorMessage(createMut.error)}</Alert>
            )}
            <TextField
              label="URL do destino"
              type="url"
              required
              maxLength={500}
              autoComplete="off"
              placeholder="https://exemplo.com/webhook"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </form>
        )}
      </Modal>
    </>
  );
}
