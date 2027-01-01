import { lookup } from 'node:dns';
import { request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const TEMPO_LIMITE_MS = 5_000;
const ENDERECO_INTERNO = 'O destino aponta para um endereço interno.';

/** Faixas que não são internet pública (IANA special-purpose). */
const internos = new BlockList();
for (const [rede, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  internos.addSubnet(rede, bits);
}
// Túneis e documentação dentro de 2000::/3; podem embutir um IPv4 interno.
for (const [rede, bits] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
] as const) {
  internos.addSubnet(rede, bits, 'ipv6');
}
const ipv6Global = new BlockList();
ipv6Global.addSubnet('2000::', 3, 'ipv6');

export function enderecoPublico(ip: string): boolean {
  return isIP(ip) === 6
    ? ipv6Global.check(ip, 'ipv6') && !internos.check(ip, 'ipv6')
    : isIP(ip) === 4 && !internos.check(ip);
}

/** Fora de produção, o receptor de teste pode rodar em http://127.0.0.1. */
const receptorLocal = (url: URL) =>
  process.env.NODE_ENV !== 'production' && url.hostname === '127.0.0.1';

/** Motivo da recusa, ou `null` se a URL pode ser um destino. */
export function problemaNaUrl(texto: string): string | null {
  if (!URL.canParse(texto)) return 'Informe uma URL válida.';
  const url = new URL(texto);
  if (receptorLocal(url)) return null;
  if (url.protocol !== 'https:') return 'O destino precisa usar HTTPS.';
  if (url.username || url.password) {
    return 'A URL não pode ter usuário e senha.';
  }
  // Outras portas alcançariam, pelo IP público da VPS, serviços que o firewall
  // só fecha para quem vem de fora.
  if (url.port) return 'O destino precisa usar a porta 443.';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return isIP(host) && !enderecoPublico(host) ? ENDERECO_INTERNO : null;
}

/**
 * Resolve e valida no mesmo passo: a conexão usa exatamente o endereço conferido,
 * então um DNS que mude de resposta entre a checagem e o envio não passa.
 */
export const resolverPublico: LookupFunction = (host, options, callback) => {
  lookup(host, { ...options, all: true }, (erro, enderecos) => {
    if (erro) return callback(erro, '');
    if (!enderecos.every(({ address }) => enderecoPublico(address))) {
      return callback(new Error(ENDERECO_INTERNO), '');
    }
    if (options.all) return callback(null, enderecos);
    callback(null, enderecos[0].address, enderecos[0].family);
  });
};

/**
 * Envia e devolve o status HTTP. Não segue redirecionamento (levaria a um
 * endereço não validado) nem lê a resposta do destino.
 */
export function enviar(
  destino: string,
  headers: Record<string, string>,
  corpo: string,
): Promise<number> {
  const problema = problemaNaUrl(destino);
  if (problema) return Promise.reject(new Error(problema));

  const url = new URL(destino);
  const request = url.protocol === 'https:' ? requestHttps : requestHttp;
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        headers,
        agent: false,
        lookup: resolverPublico,
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      },
      (res) => {
        resolve(res.statusCode ?? 0);
        res.destroy();
      },
    );
    req.on('error', reject);
    req.end(corpo);
  });
}
