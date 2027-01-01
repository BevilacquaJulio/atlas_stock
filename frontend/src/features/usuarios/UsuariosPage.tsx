import { useState } from 'react';
import { getApiErrorMessage } from '../../lib/api';
import { PageHeader } from '../../components/PageHeader';
import { TableContainer } from '../../components/ListToolbar';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { ModalFormFooter } from '../../components/ModalFormFooter';
import { Alert, Spinner } from '../../components/feedback';
import { StatusBadge } from '../../components/StatusBadge';
import { IconButton } from '../../components/IconButton';
import { IconEdit, IconPlus } from '../../components/icons';
import { CARGO_LABEL } from '../auth/auth.types';
import {
  useCreateUsuario,
  useUpdateUsuario,
  useUsuarios,
} from './usuarios.hooks';
import { UsuarioForm, type UsuarioFormValues } from './UsuarioForm';
import type { Usuario, UsuarioUpdateValues } from './usuarios.types';

export default function UsuariosPage() {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Usuario | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const query = useUsuarios();
  const createMut = useCreateUsuario();
  const updateMut = useUpdateUsuario();

  const openModal = (usuario: Usuario | null) => {
    setEditing(usuario);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async ({ ativo, ...values }: UsuarioFormValues) => {
    setFormError(null);
    try {
      if (editing) {
        const mudancas: UsuarioUpdateValues = {
          ...(values.cargo !== editing.cargo && { cargo: values.cargo }),
          ...(ativo !== editing.ativo && { ativo }),
          ...(values.senha && { senha: values.senha }),
        };
        if (Object.keys(mudancas).length > 0) {
          await updateMut.mutateAsync({ id: editing.id, values: mudancas });
        }
      } else {
        await createMut.mutateAsync(values);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(getApiErrorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Usuários"
        subtitle="Quem entra no sistema e com qual cargo."
        action={
          <Button onClick={() => openModal(null)}>
            <IconPlus width={18} height={18} />
            Novo usuário
          </Button>
        }
      />

      {query.isLoading ? (
        <Spinner />
      ) : query.isError ? (
        <Alert kind="error">{getApiErrorMessage(query.error)}</Alert>
      ) : (
        <TableContainer>
          <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-xs uppercase text-[#0a0a0a]/55">
            <tr>
              <th className="px-4 py-3">Nome</th>
              <th className="px-4 py-3">E-mail</th>
              <th className="px-4 py-3">Cargo</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {query.data?.map((u) => (
              <tr key={u.id} className="border-b border-[#f0f0f0]">
                <td className="px-4 py-3 font-medium">{u.nome}</td>
                <td className="px-4 py-3 text-[#0a0a0a]/70">{u.email}</td>
                <td className="px-4 py-3 text-[#0a0a0a]/70">
                  {CARGO_LABEL[u.cargo]}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge ativo={u.ativo} />
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end">
                    <IconButton
                      label={`Editar ${u.nome}`}
                      onClick={() => openModal(u)}
                    >
                      <IconEdit width={16} height={16} />
                    </IconButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableContainer>
      )}

      <Modal
        open={modalOpen}
        title={editing ? `Editar ${editing.nome}` : 'Novo usuário'}
        onClose={() => setModalOpen(false)}
        footer={
          <ModalFormFooter
            formId="usuario-form"
            onCancel={() => setModalOpen(false)}
            submitting={createMut.isPending || updateMut.isPending}
          />
        }
      >
        {/* Sem key, abrir outro usuário durante a animação de saída do modal
            reaproveitaria o formulário com o cargo do anterior. */}
        <UsuarioForm
          key={editing?.id ?? 'novo'}
          initial={editing ?? undefined}
          onSubmit={handleSubmit}
          error={formError}
        />
      </Modal>
    </>
  );
}
