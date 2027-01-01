import { describe, it, expect } from 'vitest';
import { assinar, cifrar, decifrar, gerarSegredo } from './segredo';

const MESTRE = 'segredo-mestre-de-teste';

describe('segredo do webhook', () => {
  it('cifra, decifra e cabe na coluna', () => {
    const segredo = gerarSegredo();
    const cifrado = cifrar(segredo, MESTRE);
    expect(cifrado).not.toContain(segredo);
    expect(cifrado.length).toBeLessThanOrEqual(255);
    expect(decifrar(cifrado, MESTRE)).toBe(segredo);
  });

  it('recusa texto adulterado ou outra chave', () => {
    const cifrado = cifrar('whsec_abc', MESTRE);
    const adulterado = Buffer.from(cifrado, 'base64');
    adulterado[adulterado.length - 1] ^= 1;
    expect(() => decifrar(adulterado.toString('base64'), MESTRE)).toThrow();
    expect(() => decifrar(cifrado, 'outra-chave')).toThrow();
  });

  it('assina como o exemplo publicado do Standard Webhooks', () => {
    expect(
      assinar(
        'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
        'msg_p5jXN8AQM9LWM0D4loKWxJek',
        1614265330,
        '{"test": 2432232314}',
      ),
    ).toBe('v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=');
  });
});
