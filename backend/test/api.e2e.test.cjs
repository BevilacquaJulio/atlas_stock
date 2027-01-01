const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { JwtService } = require('@nestjs/jwt');

// A suite cria dados: recusa qualquer banco que não seja o banco descartável da CI.
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.MYSQL_DATABASE, 'atlas_stock_ci');
assert.equal(process.env.MYSQL_HOST, '127.0.0.1');
const { PrismaService } = require('../dist/src/prisma/prisma.service.js');
const prisma = new PrismaService();
const marker = `ci-${process.pid}-${Date.now()}`;
const email = `${marker}@example.test`;
const password = 'ci-test-password-only';
const port = process.env.PORT || '3100';
const base = `http://127.0.0.1:${port}/api`;
let server;
let output = '';
let userId;
let categoryId;
let accessToken;

async function request(route, options = {}) {
  return fetch(`${base}${route}`, {
    ...options,
    signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
}

before(async () => {
  await prisma.$connect();
  const user = await prisma.usuario.create({ data: {
    nome: 'CI Admin', email, senha: await bcrypt.hash(password, 10), cargo: 'ADMINISTRADOR',
  } });
  userId = user.id;
  server = spawn(process.execPath, ['dist/src/main.js'], {
    cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: port },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [server.stdout, server.stderr]) {
    stream.on('data', (data) => { output = (output + data.toString()).slice(-8000); });
  }
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server.exitCode !== null) throw new Error(`API não iniciou: ${output}`);
    try { if ((await request('/health/ready')).ok) return; } catch { /* Aguarda o bootstrap. */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timeout iniciando API: ${output}`);
}, { timeout: 45000 });

after(async () => {
  if (server && server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once('exit', resolve));
    server.kill('SIGTERM');
    await stopped;
  }
  if (categoryId) await prisma.categoria.deleteMany({ where: { id: categoryId } });
  await prisma.usuario.deleteMany({ where: { email: { contains: marker } } });
  await prisma.$disconnect();
});

test('fluxo HTTP com API compilada e MySQL real', { timeout: 30000 }, async (t) => {
  await t.test('health público e banco pronto', async () => {
    assert.equal((await request('/health')).status, 200);
    const response = await request('/health/ready');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).database, 'up');
  });
  await t.test('rota protegida rejeita acesso sem token', async () => {
    assert.equal((await request('/categorias')).status, 401);
  });
  await t.test('login rejeita credenciais incorretas', async () => {
    const response = await request('/auth/login', {
      method: 'POST', body: JSON.stringify({ email, senha: 'incorrect' }),
    });
    assert.equal(response.status, 401);
  });
  await t.test('login autentica usuário real', async () => {
    const response = await request('/auth/login', {
      method: 'POST', body: JSON.stringify({ email, senha: password }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.user.id, userId);
    assert.equal(body.user.senha, undefined);
    assert.ok(body.accessToken);
    accessToken = body.accessToken;
  });
  await t.test('cria e consulta categoria persistida', async () => {
    const headers = { Authorization: `Bearer ${accessToken}` };
    const created = await request('/categorias', {
      method: 'POST', headers, body: JSON.stringify({ nome: marker }),
    });
    assert.equal(created.status, 201);
    categoryId = (await created.json()).id;
    const response = await request(`/categorias/${categoryId}`, { headers });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).nome, marker);
    assert.ok(await prisma.categoria.findUnique({ where: { id: categoryId } }));
  });
  await t.test('token de desbloqueio do financeiro não autentica', async () => {
    const token = new JwtService().sign(
      { purpose: 'financeiro_unlock', sub: userId },
      { secret: process.env.JWT_ACCESS_SECRET },
    );
    const response = await request('/auth/me', { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 401);
  });
  await t.test('reuso de refresh já trocado derruba a sessão derivada', async () => {
    const post = (route, body) => request(route, { method: 'POST', body: JSON.stringify(body) });
    const login = await (await post('/auth/login', { email, senha: password })).json();
    const renewed = await post('/auth/refresh', { refreshToken: login.refreshToken });
    assert.equal(renewed.status, 200);
    const { refreshToken } = await renewed.json();
    // Fora da tolerância para repetições imediatas.
    await prisma.refreshToken.updateMany({
      where: { usuarioId: userId, revokedAt: { not: null } },
      data: { revokedAt: new Date(Date.now() - 5 * 60_000) },
    });
    assert.equal((await post('/auth/refresh', { refreshToken: login.refreshToken })).status, 401);
    assert.equal((await post('/auth/refresh', { refreshToken })).status, 401);
  });
  await t.test('administrador gerencia usuários e a mudança vale na hora', async () => {
    const call = (method, route, token, body) => request(route, {
      method, body: body && JSON.stringify(body),
      // IP próprio: não gasta o limite de login dos outros testes.
      headers: { 'X-Forwarded-For': '203.0.113.20', ...(token && { Authorization: `Bearer ${token}` }) },
    });
    const admin = accessToken;
    const operador = { email: `op-${email}`, senha: 'senha-do-operador' };
    const created = await call('POST', '/usuarios', admin, { nome: 'CI Operador', ...operador });
    assert.equal(created.status, 201);
    const { id, cargo } = await created.json();
    assert.equal(cargo, 'OPERADOR');
    const login = async (senha) => call('POST', '/auth/login', null, { email: operador.email, senha });
    let sessao = await (await login(operador.senha)).json();

    for (const acao of ['pagar', 'estornar-pagamento', 'cancelar']) {
      assert.equal((await call('PATCH', `/compras/0/${acao}`, sessao.accessToken, {})).status, 403);
      assert.equal((await call('PATCH', `/compras/0/${acao}`, admin, {})).status, 404);
    }
    assert.equal((await call('GET', '/usuarios', sessao.accessToken)).status, 403);
    const dashboard = async () => (await (await call('GET', '/dashboard', sessao.accessToken)).json()).contagens;
    assert.equal((await dashboard()).despesasAPagar, undefined);

    // O token já emitido passa a valer com o cargo novo; a sessão salva cai.
    assert.equal((await call('PATCH', `/usuarios/${id}`, admin, { cargo: 'GERENTE' })).status, 200);
    assert.ok((await dashboard()).despesasAPagar);
    assert.equal((await call('POST', '/auth/refresh', null, { refreshToken: sessao.refreshToken })).status, 401);

    assert.equal((await call('PATCH', `/usuarios/${id}`, admin, { senha: 'outra-senha-longa' })).status, 200);
    assert.equal((await login(operador.senha)).status, 401);
    sessao = await (await login('outra-senha-longa')).json();
    assert.equal((await call('PATCH', `/usuarios/${id}`, admin, { ativo: false })).status, 200);
    assert.equal((await call('GET', '/auth/me', sessao.accessToken)).status, 401);
    assert.equal((await login('outra-senha-longa')).status, 401);
  });
  await t.test('o último administrador ativo não sai, nem em pedidos simultâneos', async () => {
    const outro = await prisma.usuario.create({ data: {
      nome: 'CI Admin 2', email: `admin2-${email}`, senha: 'x', cargo: 'ADMINISTRADOR',
    } });
    const desativar = (id) => request(`/usuarios/${id}`, {
      method: 'PATCH', headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ ativo: false }),
    });
    const respostas = await Promise.all([desativar(userId), desativar(outro.id)]);
    const ativos = await prisma.usuario.count({ where: { cargo: 'ADMINISTRADOR', ativo: true } });
    assert.equal(ativos, 1);
    assert.equal(respostas.filter((r) => r.status === 200).length, 1);
  });
  await t.test('limite de login conta por IP de origem', async () => {
    const attempt = (ip) => request('/auth/login', {
      method: 'POST', headers: { 'X-Forwarded-For': ip },
      body: JSON.stringify({ email, senha: 'incorrect' }),
    });
    for (let i = 0; i < 10; i++) assert.equal((await attempt('203.0.113.10')).status, 401);
    const blocked = await attempt('203.0.113.10');
    assert.equal(blocked.status, 429);
    assert.match((await blocked.json()).error.message, /Muitas tentativas/);
    assert.equal((await attempt('203.0.113.11')).status, 401);
  });
});
