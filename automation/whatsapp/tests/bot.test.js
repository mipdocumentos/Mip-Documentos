// Testes do bot de WhatsApp do MIP DOCUMENTOS.
// Sem WhatsApp e sem Supabase: usa o motor real (src/) e um canal falso.
//
// Correr: cd automation/whatsapp && npm test

const { test } = require('node:test');
const assert = require('node:assert/strict');

const risco = require('../src/risco');
const msgs = require('../src/mensagens');
const { Planificador, deveEnviarDiario } = require('../src/planificador');
const { Comandos, interpretar, esAdmin } = require('../src/comandos');
const { EstadoMemoria } = require('../src/estado');
const { FlagsMemoria } = require('../src/flags');
const { Bot } = require('../src/bot');

const HOJE = '2026-12-09';

// ---------- Documentos de exemplo ----------
function doc(over = {}) {
  return {
    id: 1,
    tipo: 'Taxa de Letreiro',
    num: 'TAE-1',
    empresa: 'Padaria Casa do Pão',
    val: '2026-12-20',
    valor: 4500,
    resp: 'Amélia',
    ...over,
  };
}

const CONJUNTO = [
  doc({ id: 1, tipo: 'Taxa de Letreiro', val: '2026-11-30', valor: 4500 }),
  doc({ id: 2, tipo: 'Declaração de IVA', empresa: 'Comercial Nampula', val: '2026-12-15', valor: 38500 }),
  doc({ id: 3, tipo: 'Contrato de Mão de Obra Estrangeira', empresa: 'Comercial Nampula', val: '2027-01-20', valor: 12000 }),
  doc({ id: 4, tipo: 'INSS Mensal', empresa: 'Transportes Namialo', val: '2026-12-22', valor: 15600 }),
  doc({ id: 5, tipo: 'Alvará / Licença de Funcionamento', val: '2027-06-30', valor: 0 }),
];

function resumoExemplo(hoje = HOJE) {
  return risco.resumo(CONJUNTO, { hoje });
}

// ---------- Configuração e canais falsos ----------
function configBase(over = {}) {
  return {
    canal: 'baileys',
    grupo: { jid: '120363000000000000@g.us', nome: 'MIP — Documentos' },
    admins: ['258841234567@s.whatsapp.net'],
    comandos: true,
    horario: { horaAlerta: 8, minHorasDiario: 20, intervaloMin: 5 },
    envio: { linkPainel: 'https://mip-documentos.vercel.app', maxDetalhes: 8, registarEnvios: true },
    servidor: { porta: 0, expor: false, token: '' },
    supabase: { url: 'https://exemplo.supabase.co', serviceKey: 'service' },
    dados: '/tmp/mip-whatsapp-test',
    logNivel: 'error',
    ...over,
  };
}

function canalFalso() {
  return {
    enviadas: [],
    jid() {
      return '120363000000000000@g.us';
    },
    async enviar(jid, texto) {
      this.enviadas.push({ jid, texto });
      return { key: { id: String(this.enviadas.length) } };
    },
    async desligar() {},
  };
}

function sbFalso(documentos = CONJUNTO) {
  const envios = [];
  return {
    envios,
    documentos: async () => documentos.map((d) => ({ ...d, companies: { nome: d.empresa } })),
    seleccionar: async (tabela, consulta = '') => {
      if (tabela === 'whatsapp_envios') return envios.slice(-1).map((e) => ({ enviado_em: e.enviado_em }));
      if (tabela === 'whatsapp_pedidos') return [];
      return [];
    },
    inserir: async (tabela, registos) => {
      if (tabela === 'whatsapp_envios') {
        for (const r of Array.isArray(registos) ? registos : [registos]) envios.push({ ...r, enviado_em: new Date().toISOString() });
      }
      return [];
    },
    actualizar: async () => [],
    upsert: async () => [],
  };
}

function criarPlanificador({ documentos = CONJUNTO, agora = () => new Date(`${HOJE}T09:00:00Z`) } = {}) {
  const canal = canalFalso();
  const estado = new EstadoMemoria();
  const sb = sbFalso(documentos);
  const plan = new Planificador({ sb, estado, canal, config: configBase(), logger: { info() {}, warn() {}, error() {}, debug() {} }, agora });
  return { plan, canal, estado, sb };
}

// ---------- Motor de risco (paridade com js/app.js) ----------
test('classificar: limites de expirado / crítico / atenção / OK', () => {
  const tipo = 'Taxa de Letreiro';
  assert.deepEqual(risco.classificar('2026-12-08', tipo, HOJE), { chave: 'red', emoji: '🔴', titulo: 'Expirado', dias: -1 });
  assert.deepEqual(risco.classificar('2026-12-09', tipo, HOJE), { chave: 'orange', emoji: '🟠', titulo: 'Crítico', dias: 0 });
  assert.equal(risco.classificar('2026-12-24', tipo, HOJE).chave, 'orange'); // +15
  assert.equal(risco.classificar('2026-12-25', tipo, HOJE).chave, 'yellow'); // +16
  assert.equal(risco.classificar('2027-01-08', tipo, HOJE).chave, 'yellow'); // +30
  assert.equal(risco.classificar('2027-01-09', tipo, HOJE).chave, 'green'); // +31
});

test('classificar: regime alargado de 90 dias para estrangeiros', () => {
  const tipo = 'Contrato de Mão de Obra Estrangeira';
  assert.equal(risco.classificar('2027-01-08', tipo, HOJE).chave, 'orange'); // +30
  assert.equal(risco.classificar('2027-01-09', tipo, HOJE).chave, 'yellow'); // +31
  assert.equal(risco.classificar('2027-03-09', tipo, HOJE).chave, 'yellow'); // +90
  assert.equal(risco.classificar('2027-03-10', tipo, HOJE).chave, 'green'); // +91
});

test('classificar: data inválida não explode nem finge OK', () => {
  assert.deepEqual(risco.classificar('', 'Taxa', HOJE), { chave: 'yellow', emoji: '🟡', titulo: 'Sem data', dias: 0 });
  assert.equal(risco.classificar(null, 'Taxa', HOJE).titulo, 'Sem data');
  assert.equal(risco.classificar('lixo', 'Taxa', HOJE).titulo, 'Sem data');
});

test('resumo: contagens, valor a pagar em 30 dias e ordenação por urgência', () => {
  const r = resumoExemplo();
  assert.deepEqual(r.contagem, { red: 1, orange: 2, yellow: 1, green: 1 });
  assert.equal(r.total, 5);
  // Só conta o que ainda vai vencer nos próximos 30 dias (o expirado fica fora).
  assert.equal(r.valorProximos30, 38500 + 15600);
  assert.equal(r.red[0].id, 1);
  assert.deepEqual(r.orange.map((d) => d.id), [2, 4]);
  assert.deepEqual(r.pendentes.map((d) => d.id), [1, 2, 4, 3]);
});

test('resumo: aceita linhas com join companies(nome)', () => {
  const r = risco.resumo([{ id: 9, tipo: 'IVA', val: '2026-12-10', companies: { nome: 'Empresa X' } }], { hoje: HOJE });
  assert.equal(r.red.length + r.orange.length, 1);
  assert.equal(r.orange[0].empresa, 'Empresa X');
});

test('hojeISO usa o fuso de Maputo', () => {
  // 2026-12-09 22:30 UTC = 2026-12-10 00:30 em Maputo (UTC+2)
  assert.equal(risco.hojeISO(new Date('2026-12-09T22:30:00Z')), '2026-12-10');
  assert.equal(risco.hojeISO(new Date('2026-12-09T21:30:00Z')), '2026-12-09');
});

// ---------- Mensagens ----------
test('alerta: inclui os três contadores no formato pedido (título + *n*)', () => {
  const texto = msgs.alertaVencimentos(resumoExemplo(), { agora: new Date(`${HOJE}T09:00:00Z`) });
  assert.match(texto, /🔴 Expirados \/ em atraso\n\*1\*/);
  assert.match(texto, /🟠 Críticos \(≤15 dias\)\n\*2\*/);
  assert.match(texto, /🟡 Atenção \(≤30 dias\)\n\*1\*/);
  assert.match(texto, /🟢 Dentro do prazo\n\*1\*/);
  assert.match(texto, /MIP DOCUMENTOS — ALERTA DE VENCIMENTOS/);
  assert.ok(texto.includes('Comercial Nampula'));
});

test('alerta: com zero pendentes mostra mensagem de situação controlada', () => {
  const vazio = risco.resumo([], { hoje: HOJE });
  const texto = msgs.alertaVencimentos(vazio, { agora: new Date(`${HOJE}T09:00:00Z`) });
  assert.match(texto, /🔴 Expirados \/ em atraso\n\*0\*/);
  assert.match(texto, /🟠 Críticos \(≤15 dias\)\n\*0\*/);
  assert.match(texto, /🟡 Atenção \(≤30 dias\)\n\*0\*/);
  assert.match(texto, /Situação controlada/);
});

test('relatório de actualização: mostra antes → depois e regularização', () => {
  const texto = msgs.relatorioAtualizacao(
    [
      {
        empresa: 'Padaria Casa do Pão',
        tipo: 'Taxa de Letreiro',
        num: 'TAE-1',
        vencimentoAntigo: '2026-11-30',
        vencimentoNovo: '2027-11-30',
        valorAnterior: 4500,
        valorNovo: 4800,
        nota: 'Pago no município',
        anexo: 'comprovativo.pdf',
      },
    ],
    { agora: new Date(`${HOJE}T10:00:00Z`), autor: 'Amélia' }
  );
  assert.match(texto, /DOCUMENTO ACTUALIZADO/);
  assert.match(texto, /Vencimento: 30 Nov 2026 → \*30 Nov 2027\*/);
  assert.match(texto, /Valor: 4500,00 MZN → \*4800,00 MZN\*/);
  assert.match(texto, /Novo estado: 🟢 \*OK\*/);
  assert.match(texto, /Documento regularizado/);
  assert.match(texto, /Registado por: \*Amélia\*/);
});

test('formatação auxiliar: moeda, datas e prazo', () => {
  assert.equal(msgs.moeda(35000), '35 000,00 MZN');
  assert.equal(msgs.moeda('0'), '0,00 MZN');
  assert.equal(msgs.dataCurta('2026-12-25'), '25 Dez 2026');
  assert.equal(msgs.dataCurta('lixo'), '—');
  assert.equal(msgs.prazo(0), 'vence hoje');
  assert.equal(msgs.prazo(1), 'vence em 1 dia');
  assert.equal(msgs.prazo(-3), 'venceu há 3 dias');
});

// ---------- Agendamento ----------
test('deveEnviarDiario: respeita a hora mínima e o intervalo de 20h', () => {
  const antesDaHora = new Date(`${HOJE}T05:00:00Z`); // 07:00 em Maputo
  assert.equal(deveEnviarDiario(null, antesDaHora, 20, 8), false);
  const depois = new Date(`${HOJE}T09:00:00Z`); // 11:00 em Maputo
  assert.equal(deveEnviarDiario(null, depois, 20, 8), true);
  const recente = new Date(depois.getTime() - 3600000).toISOString();
  assert.equal(deveEnviarDiario(recente, depois, 20, 8), false);
  const antigo = new Date(depois.getTime() - 21 * 3600000).toISOString();
  assert.equal(deveEnviarDiario(antigo, depois, 20, 8), true);
});

test('planificador: ronda envia resumo ao grupo configurado', async () => {
  const { plan, canal } = criarPlanificador();
  const resultado = await plan.executarRonda();
  assert.equal(resultado.diarioEnviado, true);
  assert.equal(canal.enviadas.length, 1);
  assert.equal(canal.enviadas[0].jid, '120363000000000000@g.us');
  assert.match(canal.enviadas[0].texto, /EXPIRADOS/);
});

test('planificador: aviso de transição só sai quando o estado agrava', async () => {
  const { plan, canal, estado } = criarPlanificador();
  // Primeiro ciclo apenas memoriza o retrato (sem avisar).
  await plan.avisosDeTransicao(resumoExemplo(), {});
  assert.equal(canal.enviadas.length, 0);

  // Documento 5 (estava OK) passa a expirado → deve avisar.
  const novos = CONJUNTO.map((d) => (d.id === 5 ? { ...d, val: '2026-12-01' } : d));
  const r2 = risco.resumo(novos, { hoje: HOJE });
  const enviados = await plan.avisosDeTransicao(r2, {});
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].documento_id, 5);
  assert.match(canal.enviadas[0].texto, /EXPIRADO/);

  // Mesma execução outra vez: não repete o aviso.
  const outraVez = await plan.avisosDeTransicao(r2, {});
  assert.equal(outraVez.length, 0);
  assert.equal(estado.avisos.get(5).estado, 'red');
});

test('planificador: pedido de actualização do painel gera relatório no grupo', async () => {
  const { plan, canal } = criarPlanificador();
  const atualizado = CONJUNTO.map((d) => (d.id === 1 ? { ...d, val: '2027-11-30' } : d));
  plan.sb.documentos = async () => atualizado.map((d) => ({ ...d, companies: { nome: d.empresa } }));

  plan.estado.pedidos.push({
    id: 10,
    tipo: 'documento_actualizado',
    documento_id: 1,
    autor: 'Amélia',
    dados: { vencimento_anterior: '2026-11-30', nota: 'Renovado' },
  });
  // documentoPorId usa seleccionar(); devolvemos a linha actualizada.
  plan.sb.seleccionar = async (tabela) => {
    if (tabela === 'whatsapp_envios') return [];
    if (tabela === 'documents') {
      const d = atualizado.find((x) => x.id === 1);
      return [{ ...d, companies: { nome: d.empresa } }];
    }
    return [];
  };

  const processados = await plan.processarPedidos();
  assert.equal(processados.length, 1);
  assert.equal(processados[0].ok, true);
  assert.equal(canal.enviadas.length, 1);
  assert.match(canal.enviadas[0].texto, /DOCUMENTO ACTUALIZADO/);
  assert.match(canal.enviadas[0].texto, /30 Nov 2026 → \*30 Nov 2027\*/);
  assert.equal(plan.estado.pedidos[0].processado_em !== undefined, true);
});

// ---------- Comandos ----------
test('interpretar: reconhece apenas comandos !mip', () => {
  assert.equal(interpretar('!mip estado'), 'estado');
  assert.equal(interpretar('  !MIP ENVIAR '), 'enviar');
  assert.equal(interpretar('!mip'), 'ajuda');
  assert.equal(interpretar('bom dia'), null);
  assert.equal(interpretar(''), null);
});

test('comandos: gestor recebe estado; estranho é bloqueado; enviar exige gestor', async () => {
  const { plan, canal } = criarPlanificador();
  const flags = new FlagsMemoria();
  const comandos = new Comandos({ planificador: plan, flags, config: configBase(), logger: { warn() {} }, agora: () => new Date(`${HOJE}T09:00:00Z`) });

  const estado = await comandos.tratar({ texto: '!mip estado', remetente: '258841234567@s.whatsapp.net', grupoJid: '120363000000000000@g.us' });
  assert.match(estado, /ALERTA DE VENCIMENTOS/);
  assert.equal(canal.enviadas.length, 0); // resposta é devolvida, não enviada pelo comando

  const bloqueado = await comandos.tratar({ texto: '!mip estado', remetente: '258849999999@s.whatsapp.net' });
  assert.match(bloqueado, /reservado a gestores/);

  const silenciar = await comandos.tratar({ texto: '!mip silenciar', remetente: '258841234567@s.whatsapp.net' });
  assert.match(silenciar, /desactivados/);
  assert.equal(flags.obter('silenciado'), true);

  const ativar = await comandos.tratar({ texto: '!mip ativar', remetente: '258841234567@s.whatsapp.net' });
  assert.match(ativar, /reactivados/);
  assert.equal(flags.obter('silenciado'), false);

  const grupo = await comandos.tratar({ texto: '!mip grupo', remetente: '258841234567@s.whatsapp.net', grupoJid: '120363000000000000@g.us', grupoNome: 'MIP' });
  assert.match(grupo, /120363000000000000@g.us/);
});

test('esAdmin compara apenas os dígitos do número', () => {
  const config = configBase();
  assert.equal(esAdmin(config, '258841234567@s.whatsapp.net'), true);
  assert.equal(esAdmin(config, '258841234567:12@s.whatsapp.net'), true);
  assert.equal(esAdmin(config, '258840000000@s.whatsapp.net'), false);
  assert.equal(esAdmin(config, ''), false);
});

// ---------- Bot ----------
test('bot: enviaResumoAgora usa o canal e regista o envio', async () => {
  const canal = canalFalso();
  const sb = sbFalso();
  const bot = new Bot({ config: configBase(), sb, canal, flags: new FlagsMemoria(), agora: () => new Date(`${HOJE}T09:00:00Z`), logger: { info() {}, warn() {}, error() {} } });
  const envio = await bot.enviarResumoAgora();
  assert.equal(envio.enviados, 1);
  assert.match(canal.enviadas[0].texto, /ALERTA DE VENCIMENTOS/);
  assert.equal(sb.envios.length, 1);
  assert.equal(bot.ultimoEnvio() !== null, true);
});

test('bot: modo silenciado não envia rondas automáticas', async () => {
  const canal = canalFalso();
  const sb = sbFalso();
  const flags = new FlagsMemoria({ silenciado: true });
  const bot = new Bot({ config: configBase(), sb, canal, flags, agora: () => new Date(`${HOJE}T09:00:00Z`), logger: { info() {}, warn() {}, error() {} } });
  const r = await bot.ronda();
  assert.equal(r.silenciado, true);
  assert.equal(canal.enviadas.length, 0);
});

test('bot: comando recebido no grupo autorizado recebe resposta', async () => {
  const canal = canalFalso();
  const sb = sbFalso();
  const bot = new Bot({ config: configBase(), sb, canal, flags: new FlagsMemoria(), agora: () => new Date(`${HOJE}T09:00:00Z`), logger: { info() {}, warn() {}, error() {} } });
  const msg = {
    key: { remoteJid: '120363000000000000@g.us', fromMe: false, participant: '258841234567@s.whatsapp.net' },
    message: { conversation: '!mip estado' },
    pushName: 'MIP',
  };
  const respostas = [];
  await bot.aoMensagem(msg, { sendMessage: async (jid, conteudo) => respostas.push({ jid, conteudo }) });
  assert.equal(respostas.length, 1);
  assert.match(respostas[0].conteudo.text, /ALERTA DE VENCIMENTOS/);
});

test('bot: comando de outro grupo é ignorado', async () => {
  const canal = canalFalso();
  const sb = sbFalso();
  const bot = new Bot({ config: configBase(), sb, canal, flags: new FlagsMemoria(), agora: () => new Date(`${HOJE}T09:00:00Z`), logger: { info() {}, warn() {}, error() {} } });
  const msg = {
    key: { remoteJid: '999@g.us', fromMe: false, participant: '258841234567@s.whatsapp.net' },
    message: { conversation: '!mip enviar' },
  };
  const respostas = [];
  await bot.aoMensagem(msg, { sendMessage: async (jid, conteudo) => respostas.push({ jid, conteudo }) });
  assert.equal(respostas.length, 0);
});

// ---------- Integridade ----------
test('mensagens não contêm HTML nem segredos', () => {
  const texto = msgs.alertaVencimentos(resumoExemplo(), { agora: new Date(`${HOJE}T09:00:00Z`) });
  assert.doesNotMatch(texto, /<(script|div|span|img|a)\b/i);
  assert.doesNotMatch(texto, /service_role|eyJ[a-zA-Z0-9_-]{20,}/);
});

test('chaveAviso diferencia documento, vencimento e estado', () => {
  const a = { id: 1, vencimento: '2026-12-20', estado: { chave: 'orange' } };
  const b = { id: 1, vencimento: '2027-12-20', estado: { chave: 'green' } };
  assert.notEqual(risco.chaveAviso(a), risco.chaveAviso(b));
  assert.equal(risco.chaveAviso(a), '1:2026-12-20:orange');
});

// ---------- Sessão do WhatsApp (Baileys) ----------
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const sessao = require('../src/sessao');
const qr = require('../src/qr');
const { CanalBaileys } = require('../src/canal-baileys');

function pastaTemporaria() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mip-sessao-'));
}

test('sessao: sem ficheiros não há credenciais', () => {
  const dir = pastaTemporaria();
  assert.equal(sessao.temCredenciais(dir), false);
  assert.equal(sessao.numeroDaSessao(dir), null);
  const estado = sessao.estadoSessao(dir);
  assert.equal(estado.existe, true);
  assert.equal(estado.credenciais, false);
  assert.equal(estado.ficheiros, 0);
});

test('sessao: lê o número e o resumo de credenciais guardadas', () => {
  const dir = pastaTemporaria();
  fs.writeFileSync(
    path.join(dir, 'creds.json'),
    JSON.stringify({ me: { id: '258841234567:12@s.whatsapp.net' }, noiseKey: 'x' })
  );
  fs.writeFileSync(path.join(dir, 'pre-key-1.json'), '{}');
  assert.equal(sessao.temCredenciais(dir), true);
  assert.equal(sessao.numeroDaSessao(dir), '258841234567');
  const estado = sessao.estadoSessao(dir);
  assert.equal(estado.ficheiros, 2);
  assert.ok(estado.bytes > 0);
});

test('sessao: credenciais corrompidas não são aceites', () => {
  const dir = pastaTemporaria();
  fs.writeFileSync(path.join(dir, 'creds.json'), '{ isto não é json');
  assert.equal(sessao.temCredenciais(dir), false);
  assert.equal(sessao.numeroDaSessao(dir), null);
});

test('sessao: eliminar apaga tudo e permite novo emparelhamento', () => {
  const dir = pastaTemporaria();
  fs.writeFileSync(path.join(dir, 'creds.json'), JSON.stringify({ me: { id: '1:1@s.whatsapp.net' } }));
  fs.mkdirSync(path.join(dir, 'sub'));
  const apagados = sessao.eliminarSessao(dir);
  assert.ok(apagados >= 2);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal(sessao.temCredenciais(dir), false);
});

test('sessao: número para emparelhamento é normalizado e validado', () => {
  assert.equal(sessao.numeroParaPareamento('+258 84 123 4567'), '258841234567');
  assert.throws(() => sessao.numeroParaPareamento('123'), /Número inválido/);
  assert.throws(() => sessao.numeroParaPareamento(''), /Número inválido/);
});

test('qr: converte o texto da Baileys em imagem para o painel', async () => {
  const resultado = await qr.paraImagem('2@abc,def,ghi==,jkl==');
  assert.equal(typeof resultado.texto, 'string');
  if (qr.disponivel()) {
    assert.match(resultado.dataUrl, /^data:image\/png;base64,/);
    assert.equal(resultado.suportado, true);
  } else {
    assert.equal(resultado.dataUrl, null);
  }
  const vazio = await qr.paraImagem('');
  assert.equal(vazio.dataUrl, null);
  const jaImagem = await qr.paraImagem('data:image/png;base64,AAA');
  assert.equal(jaImagem.dataUrl, 'data:image/png;base64,AAA');
});

test('canal Baileys: estado da sessão e recusa de pareamento duplicado', async () => {
  const dir = pastaTemporaria();
  const canal = new CanalBaileys({
    config: { sessao: dir, grupo: { jid: '' } },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  });
  const estado = canal.estadoSessao();
  assert.equal(estado.pronto, false);
  assert.equal(estado.credenciais, false);

  // Sem sessão, sem socket e sem Baileys carregado, o pareamento falha de forma explícita.
  fs.writeFileSync(path.join(dir, 'creds.json'), JSON.stringify({ me: { id: '1:1@s.whatsapp.net' } }));
  await assert.rejects(() => canal.pedirCodigoPareamento('258841234567'), /Já existe uma sessão guardada/);
  await assert.rejects(() => canal.pedirCodigoPareamento('abc'), /Número inválido/);
});

test('canal Baileys: enviar sem ligação devolve erro claro (não silencioso)', async () => {
  const dir = pastaTemporaria();
  const canal = new CanalBaileys({
    config: { sessao: dir, grupo: { jid: '1203@g.us' } },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  });
  await assert.rejects(() => canal.enviar('1203@g.us', 'teste'), /ainda não ligado/);
});

test('bot: expõe emparelhamento e terminação de sessão do canal', async () => {
  const canal = {
    pronto: false,
    ultimoQr: null,
    jid: () => '1203@g.us',
    estadoSessao: () => ({ credenciais: false, numero: null }),
    async pedirCodigoPareamento(numero) {
      return { numero, codigo: '1234-5678' };
    },
    async terminarSessao() {
      return 7;
    },
  };
  const bot = new Bot({ config: configBase(), sb: sbFalso(), canal, flags: new FlagsMemoria(), logger: { info() {}, warn() {}, error() {} } });
  assert.equal(bot.estadoSessao().credenciais, false);
  const r = await bot.pedirCodigoPareamento('258841234567');
  assert.equal(r.codigo, '1234-5678');
  assert.equal(await bot.terminarSessao(), 7);
});

// ---------- Logs em ficheiro (Serviço Windows sem consola) ----------
const { criarLogger, criarEscritorFicheiro, dataLocal } = require('../src/logger');

test('logger: escreve linha diária em disco com nível e respeita LOG_NIVEL', () => {
  const dir = pastaTemporaria();
  const log = criarLogger('info', { directorio: dir, consola: false });
  log.debug('não deve aparecer');
  log.info('olá', { a: 1 });
  log.warn('atenção');
  log.error(new Error('falha'));

  const ficheiro = path.join(dir, `bot-${dataLocal()}.log`);
  assert.ok(fs.existsSync(ficheiro), 'ficheiro do dia em falta');
  const conteudo = fs.readFileSync(ficheiro, 'utf8');
  assert.doesNotMatch(conteudo, /não deve aparecer/);
  assert.match(conteudo, /INFO\s+olá \{"a":1\}/);
  assert.match(conteudo, /WARN\s+atenção/);
  assert.match(conteudo, /ERROR\s+Error: falha/);
});

test('logger: rotação apaga logs com mais de 14 dias', () => {
  const dir = pastaTemporaria();
  const antigo = path.join(dir, 'bot-2020-01-01.log');
  fs.writeFileSync(antigo, 'velho');
  const velho = (Date.now() - 20 * 86400000) / 1000;
  fs.utimesSync(antigo, velho, velho);

  const escrever = criarEscritorFicheiro(dir, 14);
  escrever('linha nova');
  assert.equal(fs.existsSync(antigo), false, 'log antigo devia ser apagado');
  assert.ok(fs.existsSync(path.join(dir, `bot-${dataLocal()}.log`)));
});

test('logger: directoria inválida não impede o bot de arrancar', () => {
  const log = criarLogger('error', { directorio: '/caminho/que/nao/existe/e/nao/pode', consola: false });
  assert.doesNotThrow(() => log.error('mensagem'));
});

// ---------- Comandos locais sem Supabase (Windows) ----------
test('config: comandos locais funcionam sem credenciais Supabase', () => {
  const { carregarConfigLocal, caminhoAbsoluto, RAIZ } = require('../src/config');
  const config = carregarConfigLocal({});
  assert.equal(config.sessao, path.join(RAIZ, 'sessao'));
  assert.equal(config.logs, path.join(RAIZ, 'logs'));
  assert.equal(config.canal, 'baileys');

  const dir = pastaTemporaria();
  fs.writeFileSync(path.join(dir, 'creds.json'), JSON.stringify({ me: { id: '258841234567:1@s.whatsapp.net' } }));
  const comSessao = carregarConfigLocal({ WHATSAPP_SESSAO_DIR: dir, LOG_NIVEL: 'warn' });
  assert.equal(comSessao.sessao, dir);
  assert.equal(comSessao.logNivel, 'warn');
  assert.equal(sessao.temCredenciais(comSessao.sessao), true);

  // Caminho absoluto mantém-se; relativo resolve contra a pasta do bot.
  assert.equal(caminhoAbsoluto('/tmp/x', '/y'), '/tmp/x');
  assert.equal(caminhoAbsoluto('sessao', '/y'), path.join(RAIZ, 'sessao'));
});
