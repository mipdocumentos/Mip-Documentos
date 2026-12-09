#!/usr/bin/env node
'use strict';

/**
 * Ponto de entrada do bot de WhatsApp do MIP DOCUMENTOS.
 *
 *   node automation/whatsapp/src/index.js            # bot + painel + agendador
 *   node automation/whatsapp/src/index.js --qr                  # QR no terminal
 *   node automation/whatsapp/src/index.js --qr --mostrar-qr     # QR também em imagem
 *   node automation/whatsapp/src/index.js --pareamento --numero 2588...  # código de 8 dígitos
 *   node automation/whatsapp/src/index.js --grupos              # lista grupos
 *   node automation/whatsapp/src/index.js --sessao              # estado da sessão
 *   node automation/whatsapp/src/index.js --terminar-sessao     # apaga a sessão
 *   node automation/whatsapp/src/index.js --ronda               # uma ronda (cron) e sai
 *   node automation/whatsapp/src/index.js --verificar           # testa config e Supabase
 */

const path = require('node:path');
const { carregarConfig, carregarConfigLocal } = require('./config');
const { criarLogger } = require('./logger');
const { criarBot } = require('./bot');
const { resumo } = require('./risco');
const { alertaVencimentos } = require('./mensagens');

async function principal(argv = process.argv.slice(2)) {
  const modoDemo = argv.includes('--demo');
  if (modoDemo) return executarDemo(argv);

  // Comandos que só mexem na sessão local não precisam de Supabase.
  const soLocal = argv.includes('--sessao') || argv.includes('--terminar-sessao');
  const config = soLocal ? carregarConfigLocal() : carregarConfig();
  const logger = criarLogger(config.logNivel, { directorio: config.logs });
  const modoQr = argv.includes('--qr');
  const modoRonda = argv.includes('--ronda');
  const modoVerificar = argv.includes('--verificar');
  const modoGrupos = argv.includes('--grupos');
  const modoPareamento = argv.includes('--pareamento');
  const modoSessao = argv.includes('--sessao');
  const modoTerminar = argv.includes('--terminar-sessao');

  if (modoVerificar) {
    logger.info('Verificação de configuração:');
    logger.info(`Supabase: ${config.supabase.url || '(em falta)'}`);
    logger.info(`Canal:    ${config.canal}`);
    logger.info(`Grupo:    ${config.grupo.jid || '(detectado no arranque)'}`);
    logger.info(`Admins:   ${config.admins.length} número(s)`);
    const bot = await criarBot(config, { logger });
    const r = await bot.resumoAtual();
    logger.info(`Documentos: ${r.total} (🔴 ${r.contagem.red} · 🟠 ${r.contagem.orange} · 🟡 ${r.contagem.yellow} · 🟢 ${r.contagem.green})`);
    if (argv.includes('--preview')) {
      process.stdout.write(`\n${alertaVencimentos(r)}\n`);
    }
    await bot.parar();
    return 0;
  }

  // ---------- Gestão da sessão do WhatsApp (Baileys) ----------
  if (modoSessao) {
    const { estadoSessao, numeroDaSessao } = require('./sessao');
    const estado = estadoSessao(config.sessao);
    const numero = numeroDaSessao(config.sessao);
    logger.info('Sessão do WhatsApp:');
    logger.info(`  pasta:        ${config.sessao}`);
    logger.info(`  credenciais:  ${estado.credenciais ? 'presentes' : 'ausentes'}`);
    logger.info(`  número:       ${numero ? `+${numero}` : '—'}`);
    logger.info(`  ficheiros:    ${estado.ficheiros} (${Math.round(estado.bytes / 1024)} KB)`);
    logger.info(`  actualizada:  ${estado.actualizada || '—'}`);
    return 0;
  }

  if (modoTerminar) {
    const { eliminarSessao } = require('./sessao');
    const apagados = eliminarSessao(config.sessao);
    logger.info(`Sessão apagada (${apagados} ficheiro(s)). A próxima execução volta a pedir QR/pareamento.`);
    return 0;
  }

  if (modoPareamento) {
    const bot = await criarBot(config, { logger });
    const numero = valorDe(argv, '--numero') || config.pareamento.numero;
    if (!numero) {
      logger.error('Indique o número: --pareamento --numero 258841234567 (com indicativo).');
      await bot.parar();
      return 1;
    }
    logger.info(`A pedir código de emparelhamento para +${numero}…`);
    const resultado = await bot.pedirCodigoPareamento(numero);
    logger.info(`Código de emparelhamento: ${resultado.codigo}`);
    logger.info('No telemóvel: WhatsApp → Dispositivos ligados → Ligar com número de telefone → introduza o código.');
    // Mantém a ligação aberta até a sessão ser confirmada.
    const limite = 5 * 60000;
    const inicio = Date.now();
    await esperarAte(() => bot.pronto(), limite, 1000);
    if (bot.pronto()) logger.info('✅ Sessão ligada com sucesso.');
    else logger.warn('A sessão não foi confirmada a tempo. Repita o comando.');
    await bot.parar();
    return bot.pronto() ? 0 : 1;
  }

  if (modoGrupos) {
    const bot = await criarBot(config, { logger });
    if (!bot.pronto()) {
      logger.error('WhatsApp não está ligado. Execute `npm start` (ou --qr/--pareamento) primeiro.');
      await bot.parar();
      return 1;
    }
    const grupos = await bot.listarGrupos();
    logger.info(`${grupos.length} grupo(s):`);
    for (const g of grupos) {
      logger.info(`  ${g.nome} — ${g.jid} (${g.participantes} membros)`);
    }
    logger.info('Para usar um deles: WHATSAPP_GRUPO_JID=<jid> ou no painel → «Usar este».');
    await bot.parar();
    return 0;
  }

  if (modoRonda) {
    const bot = await criarBot(config, { logger });
    const resultado = await bot.ronda({ forcarResumo: argv.includes('--forcar') });
    logger.info('Ronda terminada.', resultado);
    await bot.parar();
    return 0;
  }

  const bot = await criarBot(config, { logger });
  logger.info(`Node ${process.version} · ${process.platform} ${process.arch} · cwd ${process.cwd()}`);
  logger.info(`Sessão: ${config.sessao}`);
  logger.info(`Logs:   ${config.logs}`);
  if (config.canal === 'baileys' && require('./sessao').temCredenciais(config.sessao)) {
    logger.info(`Sessão WhatsApp encontrada (+${require('./sessao').numeroDaSessao(config.sessao) || '?'}).`);
  } else if (config.canal === 'baileys') {
    logger.warn('Sem sessão do WhatsApp. Use --qr ou --pareamento --numero 258... para ligar.');
  }
  if (modoQr) {
    logger.info('A ligar ao WhatsApp para obter o QR code…');
    await bot.canal.ligar((qr) => {
      // Mostra o QR em ASCII no terminal.
      try {
        // eslint-disable-next-line global-require
        const qrcode = require('qrcode-terminal');
        qrcode.generate(qr, { small: true });
      } catch {
        logger.info('QR (dataURL):', String(qr).slice(0, 120), '…');
        logger.info('Instale qrcode-terminal (npm i) para ver o QR no terminal, ou abra /api/qr.');
      }
    });
    return 0;
  }

  await bot.iniciar();
  logger.info('Bot em execução. Ctrl+C para parar.');

  const encerrar = async (sinal) => {
    logger.info(`Sinal ${sinal} recebido — a encerrar…`);
    try {
      await bot.parar();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => encerrar('SIGINT'));
  process.on('SIGTERM', () => encerrar('SIGTERM'));
  return null;
}

/** Arranque sem credenciais: dados de exemplo em memória + painel. */
async function executarDemo(argv = []) {
  const logger = criarLogger(process.env.LOG_NIVEL || 'info', { directorio: path.join(__dirname, '..', 'logs') });
  const demo = require('./demo');
  const { Bot } = require('./bot');
  const { FlagsMemoria } = require('./flags');
  const config = {
    canal: 'demo',
    grupo: { jid: '120363000000000000@g.us', nome: 'MIP — Documentos (demo)', autoDetectar: false },
    admins: [],
    comandos: false,
    horario: { horaAlerta: 0, minHorasDiario: 20, intervaloMin: 5 },
    envio: { linkPainel: 'https://mip-documentos.vercel.app', maxDetalhes: 8, registarEnvios: false },
    servidor: { porta: Number(process.env.WHATSAPP_PORTA || 3001), expor: true, token: '' },
    supabase: { url: '(demo)', serviceKey: '(demo)' },
    dados: process.env.WHATSAPP_DIR_DADOS || '/tmp/mip-whatsapp-demo',
    logNivel: process.env.LOG_NIVEL || 'info',
  };
  logger.info('MODO DEMONSTRAÇÃO — dados de exemplo, sem Supabase e sem WhatsApp real.');
  const bot = new Bot({
    config,
    sb: demo.criarSupabaseDemo(),
    canal: demo.criarCanalDemo(logger),
    flags: new FlagsMemoria(),
    logger,
  });
  await bot.iniciar();
  if (argv.includes('--enviar')) await bot.enviarResumoAgora();
  logger.info(`Painel de demonstração em http://0.0.0.0:${config.servidor.porta}`);
  return null;
}

/** Lê `--flag valor` da linha de comandos. */
function valorDe(argv, flag) {
  const i = argv.indexOf(flag);
  if (i === -1) return '';
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : '';
}

/** Espera até a condição ser verdadeira (ou o limite). */
function esperarAte(condicao, limiteMs = 15000, passoMs = 500) {
  return new Promise((resolve) => {
    const inicio = Date.now();
    const t = setInterval(() => {
      if (condicao() || Date.now() - inicio > limiteMs) {
        clearInterval(t);
        resolve(condicao());
      }
    }, passoMs);
  });
}

if (require.main === module) {
  principal().then((codigo) => {
    if (codigo !== null) process.exit(codigo);
  }).catch((e) => {
    // eslint-disable-next-line no-console
    console.error('Falha ao iniciar o bot:', e.message);
    process.exit(1);
  });
}

module.exports = { principal, resumo };
