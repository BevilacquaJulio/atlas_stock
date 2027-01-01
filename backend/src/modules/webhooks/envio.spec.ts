import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  enderecoPublico,
  enviar,
  problemaNaUrl,
  resolverPublico,
} from './envio';

describe('destinos permitidos', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['8.8.8.8', '172.15.0.1', '172.32.0.1', '2606:4700::1111'])(
    'aceita o endereço público %s',
    (ip) => expect(enderecoPublico(ip)).toBe(true),
  );

  it.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:10.0.0.1',
    '64:ff9b::a00:1',
    '2002:a00:1::',
    'fd00::1',
    'fe80::1',
    'ff02::1',
    'nao-e-ip',
  ])('recusa %s', (ip) => expect(enderecoPublico(ip)).toBe(false));

  it.each([
    'texto',
    'http://exemplo.com/hook',
    'https://usuario:senha@exemplo.com',
    'https://exemplo.com:3306',
    'https://127.0.0.1/',
    // Outras grafias de 127.0.0.1 e da rede interna.
    'https://2130706433/',
    'https://0x7f.1/',
    'https://[::1]/',
    'https://[::ffff:10.0.0.1]/',
    'http://127.0.0.1:4000',
  ])('recusa a URL %s em produção', (url) => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(problemaNaUrl(url)).not.toBeNull();
  });

  it('aceita HTTPS público em produção e o receptor local só fora dela', () => {
    expect(problemaNaUrl('http://127.0.0.1:4000')).toBeNull();
    vi.stubEnv('NODE_ENV', 'production');
    expect(problemaNaUrl('https://exemplo.com/hook?token=1')).toBeNull();
  });

  it('recusa um nome que resolve para endereço interno', async () => {
    const erro = await new Promise((resolve) =>
      resolverPublico('localhost', {}, resolve),
    );
    expect(String(erro)).toContain('endereço interno');
  });
});

describe('enviar', () => {
  let server: Server;
  const iniciar = async (resposta: RequestListener) => {
    server = createServer(resposta);
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  };
  afterEach(() => {
    vi.restoreAllMocks();
    server.closeAllConnections();
    server.close();
  });

  it('não segue redirecionamento', async () => {
    const caminhos: unknown[] = [];
    const url = await iniciar((req, res) => {
      caminhos.push(req.url);
      res.writeHead(302, { location: '/interno' }).end();
    });
    await expect(enviar(url, {}, '{}')).resolves.toBe(302);
    expect(caminhos).toEqual(['/']);
  });

  it('desiste de destino que não responde em 5 segundos', async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const espiao = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation(() => timeout(50));
    const url = await iniciar(() => undefined);
    await expect(enviar(url, {}, '{}')).rejects.toThrow();
    expect(espiao).toHaveBeenCalledWith(5_000);
  });
});
