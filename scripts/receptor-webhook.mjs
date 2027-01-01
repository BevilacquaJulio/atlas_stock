// Receptor de teste dos webhooks do Atlas: confere a assinatura e mostra o que chegou.
//   WEBHOOK_SECRET=whsec_... node scripts/receptor-webhook.mjs [porta]
// Escuta só em 127.0.0.1. Fora de produção, cadastre http://127.0.0.1:<porta> como destino.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';

const TOLERANCIA_S = 5 * 60;
const porta = Number(process.argv[2] ?? 4000);
const segredo = process.env.WEBHOOK_SECRET ?? '';
if (!segredo.startsWith('whsec_')) {
  console.error('Defina WEBHOOK_SECRET com o segredo exibido ao cadastrar o destino.');
  process.exit(1);
}
const chave = Buffer.from(segredo.slice('whsec_'.length), 'base64');
const recebidos = new Set();

function assinaturaConfere(headers, corpo) {
  const { 'webhook-id': id, 'webhook-timestamp': horario, 'webhook-signature': assinatura } = headers;
  // Horário antigo = possível repetição de um envio capturado.
  if (!(Math.abs(Date.now() / 1000 - Number(horario)) <= TOLERANCIA_S)) return false;
  const esperada = Buffer.from(
    `v1,${createHmac('sha256', chave).update(`${id}.${horario}.${corpo}`).digest('base64')}`,
  );
  const recebida = Buffer.from(assinatura ?? '');
  return recebida.length === esperada.length && timingSafeEqual(recebida, esperada);
}

createServer(async (req, res) => {
  const corpo = await text(req);
  if (!assinaturaConfere(req.headers, corpo)) {
    console.log('RECUSADO: assinatura ou horário inválido');
    res.writeHead(401).end();
    return;
  }
  const id = req.headers['webhook-id'];
  console.log(`${recebidos.has(id) ? 'REPETIDO' : 'RECEBIDO'}: ${corpo}`);
  recebidos.add(id);
  res.writeHead(204).end();
}).listen(porta, '127.0.0.1', () => console.log(`Receptor em http://127.0.0.1:${porta}`));
