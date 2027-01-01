import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { TextField } from '../../components/form/TextField';
import { SelectField } from '../../components/form/SelectField';
import { SwitchField } from '../../components/form/SwitchField';
import { Alert } from '../../components/feedback';
import { CARGO_LABEL, type Cargo } from '../auth/auth.types';
import type { Usuario } from './usuarios.types';

const senha = z
  .string()
  .min(12, 'Mínimo de 12 caracteres.')
  .max(72, 'Máximo de 72 caracteres.');

const createSchema = z.object({
  nome: z.string().trim().min(2, 'Mínimo de 2 caracteres.').max(150),
  email: z.string().trim().email('E-mail inválido.').max(180),
  cargo: z.enum(['ADMINISTRADOR', 'GERENTE', 'OPERADOR']),
  ativo: z.boolean(),
  senha,
});
// Na edição, nome e e-mail não mudam e a senha em branco mantém a atual.
const updateSchema = createSchema.extend({ senha: senha.or(z.literal('')) });

export type UsuarioFormValues = z.infer<typeof createSchema>;

const CARGOS = (Object.keys(CARGO_LABEL) as Cargo[]).map((value) => ({
  value,
  label: CARGO_LABEL[value],
}));

export function UsuarioForm({
  initial,
  onSubmit,
  error,
}: {
  initial?: Usuario;
  onSubmit: (values: UsuarioFormValues) => void;
  error?: string | null;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<UsuarioFormValues>({
    resolver: zodResolver(initial ? updateSchema : createSchema),
    defaultValues: {
      nome: initial?.nome ?? '',
      email: initial?.email ?? '',
      cargo: initial?.cargo ?? 'OPERADOR',
      ativo: initial?.ativo ?? true,
      senha: '',
    },
  });

  return (
    <form
      id="usuario-form"
      onSubmit={handleSubmit(onSubmit)}
      className="flex flex-col gap-4"
    >
      {error && <Alert kind="error">{error}</Alert>}
      {initial ? (
        <p className="text-sm text-[#0a0a0a]/55">
          Qualquer alteração encerra as sessões abertas deste usuário.
        </p>
      ) : (
        <>
          <TextField
            label="Nome"
            autoComplete="off"
            error={errors.nome?.message}
            {...register('nome')}
          />
          <TextField
            label="E-mail"
            type="email"
            autoComplete="off"
            error={errors.email?.message}
            {...register('email')}
          />
        </>
      )}
      <SelectField
        label="Cargo"
        options={CARGOS}
        error={errors.cargo?.message}
        {...register('cargo')}
      />
      <TextField
        label={initial ? 'Nova senha' : 'Senha'}
        type="password"
        autoComplete="new-password"
        placeholder={
          initial ? 'Deixe em branco para manter a atual' : undefined
        }
        error={errors.senha?.message}
        {...register('senha')}
      />
      {initial && (
        <SwitchField
          label="Ativo"
          description="Usuários inativos não conseguem entrar no sistema."
          {...register('ativo')}
        />
      )}
    </form>
  );
}
