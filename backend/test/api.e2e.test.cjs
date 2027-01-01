const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const net = require('node:net');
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

function call(method, route, token, body, headers) {
  return request(route, {
    method, body: body && JSON.stringify(body),
    // IP próprio: não gasta o limite de login dos outros testes.
    headers: { 'X-Forwarded-For': '203.0.113.20', ...(token && { Authorization: `Bearer ${token}` }), ...headers },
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

test('fluxo HTTP com API compilada e MySQL real', { timeout: 120000 }, async (t) => {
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
  await t.test('da compra ao estoque, projeto e financeiro, respeitando os cargos', async (t) => {
    const entrar = async (cargo) => {
      const login = { email: `${cargo.toLowerCase()}-${email}`, senha: password };
      await prisma.usuario.create({
        data: { nome: cargo, email: login.email, senha: await bcrypt.hash(password, 10), cargo },
      });
      return (await (await call('POST', '/auth/login', null, login)).json()).accessToken;
    };
    const operador = await entrar('OPERADOR');
    const gerente = await entrar('GERENTE');
    const ok = async (token, method, route, body) => {
      const response = await call(method, route, token, body);
      const texto = await response.text();
      assert.ok(response.ok, `${method} ${route}: ${response.status} ${texto}`);
      return texto && JSON.parse(texto);
    };
    const status = async (...args) => (await call(...args)).status;
    t.after(async () => {
      await prisma.receita.deleteMany({ where: { descricao: marker } });
      await prisma.compra.deleteMany({ where: { fornecedor: { nomeRazaoSocial: marker } } });
      await prisma.projeto.deleteMany({ where: { cliente: { nomeCompleto: marker } } });
      await prisma.produto.deleteMany({ where: { codigo: { startsWith: marker } } });
      await prisma.fornecedor.deleteMany({ where: { nomeRazaoSocial: marker } });
      await prisma.cliente.deleteMany({ where: { nomeCompleto: marker } });
    });

    const fornecedor = await ok(operador, 'POST', '/fornecedores', {
      nomeRazaoSocial: marker, cpfCnpj: '52998224725',
    });
    const produto = (letra) => ok(operador, 'POST', '/produtos', {
      codigo: `${marker}-${letra}`, nome: `Produto ${letra}`, categoriaId: categoryId, unidadeMedida: 'UN',
    });
    const a = await produto('A');
    const b = await produto('B');
    const saldo = async ({ id }) => {
      const { quantidadeEstoque, custoMedio } = await ok(operador, 'GET', `/produtos/${id}`);
      return [Number(quantidadeEstoque), Number(custoMedio)];
    };
    const comprar = (...itens) => ok(operador, 'POST', '/compras', {
      fornecedorId: fornecedor.id,
      itens: itens.map(([{ id }, quantidade, valorUnitario]) => ({ produtoId: id, quantidade, valorUnitario })),
    });

    // Operador registra e recebe; só o gerente paga. O estoque só muda no recebimento.
    const primeira = await comprar([a, 10, 5], [b, 1, 100]);
    assert.equal(Number(primeira.valorTotal), 150);
    assert.equal(await status('PATCH', `/compras/${primeira.id}/confirmar`, operador), 400);
    assert.equal(await status('PATCH', `/compras/${primeira.id}/pagar`, operador, {}), 403);
    await ok(gerente, 'PATCH', `/compras/${primeira.id}/pagar`, {});
    assert.deepEqual(await saldo(a), [0, 0]);
    await ok(operador, 'PATCH', `/compras/${primeira.id}/confirmar`);
    assert.deepEqual(await saldo(a), [10, 5]);

    const segunda = await comprar([a, 10, 7]);
    await ok(gerente, 'PATCH', `/compras/${segunda.id}/pagar`, {});
    await ok(operador, 'PATCH', `/compras/${segunda.id}/confirmar`);
    assert.deepEqual(await saldo(a), [20, 6]);

    // Compras simultâneas com os mesmos itens em ordem trocada: nenhuma derruba a outra.
    const simultaneas = [];
    for (let i = 0; i < 6; i++) {
      const itens = [[a, 1, 6], [b, 1, 100]];
      const { id } = await comprar(...(i % 2 ? itens : itens.reverse()));
      await ok(gerente, 'PATCH', `/compras/${id}/pagar`, {});
      simultaneas.push(id);
    }
    for (const [acao, estoque] of [['confirmar', 26], ['desconfirmar', 20]]) {
      await Promise.all(simultaneas.map((id) => ok(operador, 'PATCH', `/compras/${id}/${acao}`)));
      assert.deepEqual(await saldo(a), [estoque, 6]);
    }

    // Consumo no projeto: baixa o estoque e nunca deixa negativo, nem com pedidos simultâneos.
    const cliente = await prisma.cliente.create({
      data: {
        nomeCompleto: marker, cpfCnpj: '00000000000',
        veiculos: { create: { placa: 'CI11111', marca: 'CI', modelo: 'CI' } },
      },
      include: { veiculos: true },
    });
    const projeto = await ok(operador, 'POST', '/projetos', {
      clienteId: cliente.id, veiculoId: cliente.veiculos[0].id,
    });
    const consumir = () => status('POST', `/projetos/${projeto.id}/consumos`, operador, {
      tipo: 'PRODUTO', produtoId: a.id, quantidade: 12, valorUnitario: 9,
    });
    assert.deepEqual((await Promise.all([consumir(), consumir()])).sort(), [201, 400]);
    assert.deepEqual(await saldo(a), [8, 6]);
    const { consumos } = await ok(operador, 'GET', `/projetos/${projeto.id}`);
    assert.deepEqual(consumos.map((c) => Number(c.valorTotal)), [108]);

    // O estorno de uma entrada já consumida é recusado por inteiro.
    assert.equal(await status('PATCH', `/compras/${primeira.id}/desconfirmar`, operador), 400);
    assert.equal((await ok(operador, 'GET', `/compras/${primeira.id}`)).status, 'CONFIRMADA');
    assert.deepEqual(await saldo(b), [1, 100]);

    // Estoque mínimo é de cada produto, e o painel conta todos os que chegaram a ele.
    const baixos = async () => {
      const { contagens } = await ok(operador, 'GET', '/dashboard');
      return [contagens.produtosEstoqueBaixoTotal, contagens.produtosEstoqueBaixo.some((p) => p.id === a.id)];
    };
    const [antes, naLista] = await baixos();
    assert.equal(naLista, false);
    await ok(operador, 'PATCH', `/produtos/${a.id}`, { estoqueMinimo: 8 });
    assert.deepEqual(await baixos(), [antes + 1, true]);
    await ok(operador, 'PATCH', `/produtos/${a.id}`, { estoqueMinimo: 7.999 });
    assert.deepEqual(await baixos(), [antes, false]);

    // Financeiro: senha própria, e o desbloqueio não serve para outra pessoa.
    const financeiroSenhaHash = await bcrypt.hash('senha-do-financeiro', 10);
    await prisma.configSistema.upsert({
      where: { id: 1 }, create: { financeiroSenhaHash }, update: { financeiroSenhaHash },
    });
    const despesas = `/financeiro/despesas?search=${marker}`;
    assert.equal(await status('GET', despesas, gerente), 403);
    assert.equal(await status('POST', '/financeiro/desbloquear', gerente, { senha: 'errada' }), 401);
    const { token } = await ok(gerente, 'POST', '/financeiro/desbloquear', { senha: 'senha-do-financeiro' });
    const financeiro = async (cargo, method, route, body) => call(method, route, cargo, body, {
      'X-Financeiro-Token': token,
    });
    assert.equal((await financeiro(operador, 'GET', despesas)).status, 403);
    const aberta = await comprar([a, 2, 10]);
    const { data } = await (await financeiro(gerente, 'GET', despesas)).json();
    assert.equal(data.length, 9);
    const daCompra = (id) => data.find((d) => d.compraId === id);
    assert.equal(daCompra(primeira.id).status, 'PAGO');
    assert.equal(Number(daCompra(primeira.id).valor), 150);
    assert.equal(daCompra(aberta.id).status, 'A_PAGAR');
    // Despesa de compra só se paga pela compra.
    assert.equal((await financeiro(gerente, 'PATCH', `/financeiro/despesas/${daCompra(aberta.id).id}/pagar`, {})).status, 400);

    const receita = await financeiro(gerente, 'POST', '/financeiro/receitas', {
      descricao: marker, valor: 500, clienteId: cliente.id, projetoId: projeto.id,
    });
    assert.equal(receita.status, 201);
    const receber = `/financeiro/receitas/${(await receita.json()).id}/receber`;
    assert.equal((await financeiro(gerente, 'PATCH', receber, {})).status, 200);
    assert.equal((await financeiro(gerente, 'PATCH', receber, {})).status, 400);
    // Cliente que não existe é erro do pedido, não da API.
    assert.equal((await financeiro(gerente, 'POST', '/financeiro/receitas', {
      descricao: marker, valor: 1, clienteId: 999999999,
    })).status, 409);

    // Exclusões: só quem pode, e nunca o que já tem histórico.
    for (const route of [`/projetos/${projeto.id}`, `/produtos/${a.id}`, `/clientes/${cliente.id}`]) {
      assert.equal(await status('DELETE', route, operador), 403);
    }
    assert.equal(await status('DELETE', `/produtos/${a.id}/permanente`, gerente), 403);
  });
  await t.test('mudança de status vira um webhook assinado, sem duplicar nem se perder', async (t) => {
    const call = (method, route, body) => request(route, {
      method, body: JSON.stringify(body), headers: { Authorization: `Bearer ${accessToken}` },
    });
    const ate = async (condicao) => {
      for (let i = 0; i < 150; i++) {
        const valor = await condicao();
        if (valor) return valor;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      throw new Error(`Condição não atingida. Saída: ${saida}`);
    };
    const raiz = path.resolve(__dirname, '..', '..');
    let saida = '';
    const iniciar = (args, env) => {
      const filho = spawn(process.execPath, args, { cwd: raiz, env: { ...process.env, ...env } });
      for (const stream of [filho.stdout, filho.stderr]) {
        stream.on('data', (data) => { saida += data.toString(); });
      }
      t.after(() => filho.kill('SIGKILL'));
      return filho;
    };

    assert.equal((await call('POST', '/webhooks/destinos', { url: 'https://10.0.0.1' })).status, 400);
    const criado = await call('POST', '/webhooks/destinos', { url: 'http://127.0.0.1:3199/' });
    assert.equal(criado.status, 201);
    const { id: destinoId, segredo } = await criado.json();
    const lista = await request('/webhooks/destinos', { headers: { Authorization: `Bearer ${accessToken}` } });
    assert.doesNotMatch(await lista.text(), /segredo|whsec_/i);

    const cliente = await prisma.cliente.create({
      data: {
        nomeCompleto: marker, cpfCnpj: '00000000000',
        veiculos: { create: { placa: 'CI00000', marca: 'CI', modelo: 'CI' } },
      },
      include: { veiculos: true },
    });
    const projeto = await prisma.projeto.create({
      data: { clienteId: cliente.id, veiculoId: cliente.veiculos[0].id, usuarioId: userId },
    });
    t.after(async () => {
      await prisma.webhookEntrega.deleteMany({ where: { destinoId } });
      await prisma.webhookEvento.deleteMany({ where: { entregas: { none: {} } } });
      await prisma.webhookDestino.delete({ where: { id: destinoId } });
      await prisma.projeto.delete({ where: { id: projeto.id } });
      await prisma.cliente.delete({ where: { id: cliente.id } });
    });

    const mudar = () => call('PATCH', `/projetos/${projeto.id}/status`, { status: 'EM_ANDAMENTO' });
    const respostas = await Promise.all([mudar(), mudar()]);
    assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 400]);
    const entregas = await prisma.webhookEntrega.findMany({ where: { destinoId } });
    assert.equal(entregas.length, 1);
    const where = { id: entregas[0].id };
    const entrega = () => prisma.webhookEntrega.findUnique({ where });

    // Destino fora do ar: fica para depois.
    const parar = async (filho) => {
      const parou = new Promise((resolve) => filho.once('exit', resolve));
      filho.kill('SIGTERM');
      assert.equal(await parou, 0);
    };
    const direto = iniciar(['backend/dist/src/worker.js']);
    await ate(async () => (await entrega()).erro);
    const adiada = await entrega();
    assert.equal(adiada.status, 'PENDENTE');
    assert.equal(adiada.tentativas, 1);
    assert.ok(adiada.proximaTentativaEm > new Date(Date.now() + 30_000));

    // Voltou: recebe, com assinatura válida e sem dado pessoal.
    iniciar(['scripts/receptor-webhook.mjs', '3199'], { WEBHOOK_SECRET: segredo });
    await ate(() => saida.includes('Receptor em'));
    await prisma.webhookEntrega.update({ where, data: { proximaTentativaEm: new Date() } });
    await ate(async () => (await entrega()).status === 'ENTREGUE');
    assert.match(saida, /RECEBIDO: .*projeto\.status_alterado/);
    assert.ok(saida.includes(`"projetoId":${projeto.id}`));
    assert.doesNotMatch(saida, /RECUSADO/);
    assert.ok(!saida.includes(marker));

    await parar(direto);

    // Com RabbitMQ, atrás de um proxy que simula a queda dele.
    const conexoes = new Set();
    const proxy = net.createServer((cliente) => {
      const rabbit = net.connect(5672, process.env.RABBITMQ_HOST);
      for (const [de, para] of [[cliente, rabbit], [rabbit, cliente]]) {
        conexoes.add(de);
        de.on('error', () => {}).on('close', () => para.destroy()).pipe(para);
      }
    });
    const subir = () => new Promise((resolve) => proxy.listen(5673, '127.0.0.1', resolve));
    const derrubar = () => {
      proxy.close();
      for (const conexao of conexoes) conexao.destroy();
    };
    t.after(derrubar);

    // RabbitMQ fora do ar: a API responde e a entrega espera no MySQL, sem gastar tentativa.
    const comFila = iniciar(['backend/dist/src/worker.js'], {
      RABBITMQ_URL: 'amqp://ci:ci-rabbit@127.0.0.1:5673',
    });
    assert.equal((await call('PATCH', `/projetos/${projeto.id}/status`, { status: 'CONCLUIDO' })).status, 200);
    await ate(() => saida.includes('ECONNREFUSED 127.0.0.1:5673'));
    const ultima = () => prisma.webhookEntrega.findFirst({ where: { destinoId }, orderBy: { id: 'desc' } });
    const parada = await ultima();
    assert.notEqual(parada.id, entregas[0].id);
    assert.equal(parada.status, 'PENDENTE');
    assert.equal(parada.tentativas, 0);

    await subir();
    await ate(async () => (await ultima()).status === 'ENTREGUE');
    assert.equal((await ultima()).tentativas, 1);

    // Cai de novo com o worker conectado e volta: o reenvio manual sai pela fila.
    derrubar();
    await prisma.webhookEntrega.update({ where: { id: parada.id }, data: { status: 'FALHOU' } });
    assert.equal((await call('POST', `/webhooks/entregas/${parada.id}/reenviar`)).status, 204);
    await new Promise((resolve) => setTimeout(resolve, 6000));
    assert.equal((await ultima()).status, 'PENDENTE');
    await subir();
    await ate(async () => (await ultima()).status === 'ENTREGUE');

    // Cada entrega chegou uma vez; o reenvio repete o ID, e o receptor percebe.
    assert.equal(saida.match(/RECEBIDO:/g).length, 2);
    assert.equal(saida.match(/REPETIDO:/g).length, 1);

    // Sem memória, o RabbitMQ para de aceitar mensagens sem cair: o worker espera e retoma.
    const memoria = (limite) => execFileSync('docker', [
      'exec', 'bl_rabbitmq', 'rabbitmqctl', '-q', 'set_vm_memory_high_watermark', 'absolute', limite,
    ]);
    const reenviar = async () => {
      await prisma.webhookEntrega.update({ where: { id: parada.id }, data: { status: 'FALHOU' } });
      assert.equal((await call('POST', `/webhooks/entregas/${parada.id}/reenviar`)).status, 204);
    };
    memoria('1MB');
    t.after(() => memoria('192MB'));
    await reenviar();
    await ate(() => saida.includes('RabbitMQ sem memória ou disco'));
    await reenviar();
    await new Promise((resolve) => setTimeout(resolve, 6000));
    assert.equal((await ultima()).status, 'PENDENTE');
    memoria('192MB');
    await ate(async () => (await ultima()).status === 'ENTREGUE');
    await parar(comFila);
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
