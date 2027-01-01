import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

const PREFIXO = 'whsec_';

/**
 * Chave derivada do JWT_REFRESH_SECRET, com contexto próprio.
 * shortcut: trocar o JWT_REFRESH_SECRET invalida os segredos salvos e exige
 * recadastrar os destinos; usar uma variável própria se isso virar rotina.
 */
const derivarChave = (mestre: string) =>
  Buffer.from(hkdfSync('sha256', mestre, '', 'atlas-webhook-segredo', 32));

export const gerarSegredo = () =>
  PREFIXO + randomBytes(32).toString('base64');

/** AES-256-GCM, guardado como base64 de iv (12) + tag (16) + texto cifrado. */
export function cifrar(texto: string, mestre: string): string {
  const iv = randomBytes(12);
  const cifra = createCipheriv('aes-256-gcm', derivarChave(mestre), iv);
  const corpo = Buffer.concat([cifra.update(texto, 'utf8'), cifra.final()]);
  return Buffer.concat([iv, cifra.getAuthTag(), corpo]).toString('base64');
}

export function decifrar(cifrado: string, mestre: string): string {
  const dados = Buffer.from(cifrado, 'base64');
  const decifra = createDecipheriv(
    'aes-256-gcm',
    derivarChave(mestre),
    dados.subarray(0, 12),
    { authTagLength: 16 },
  );
  decifra.setAuthTag(dados.subarray(12, 28));
  return Buffer.concat([
    decifra.update(dados.subarray(28)),
    decifra.final(),
  ]).toString('utf8');
}

/** Assinatura no padrão Standard Webhooks (standardwebhooks.com). */
export function assinar(
  segredo: string,
  id: string,
  timestamp: number,
  corpo: string,
): string {
  const chave = Buffer.from(segredo.slice(PREFIXO.length), 'base64');
  const hmac = createHmac('sha256', chave)
    .update(`${id}.${timestamp}.${corpo}`)
    .digest('base64');
  return `v1,${hmac}`;
}
