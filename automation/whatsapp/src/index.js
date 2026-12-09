#!/usr/bin/env node
'use strict';

/**
 * Ponto de entrada do bot de WhatsApp do MIP DOCUMENTOS.
 *
 *   node automation/whatsapp/src/index.js            # bot + painel + agendador
 *   node automation/whatsapp/src/index.js --qr       # mostra o QR no terminal
 *   node automation/whatsapp/src/index.js --ronda    # uma ronda (cron/CI) e sai
 *   node automation/whatsapp/src/index.js --verificar # testa config e Supabase
 */

const { carregarConfig } = require('./config');
const { criarLogger } = require('./logger');
const { criarBot } = require('./bot');
const { resumo } = require('./risco');
const { alertaVencimentos } = require('./mensagens');

async function principal(argv = process.argv.slice(2)) {
  const modoDemo = argv.includes('--demo');
  if (modoDemo) return executarDemo(argv);
  const config = carregarConfig();
  const logger = criarLogger(config.logNivel);
  const modoQr = argv.includes('--qr');
  const modoRonda = argv.includes('--ronda');
  const modoVerificar = argv.includes('--verificar');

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

  if (modoRonda) {
    const bot = await criarBot(config, { logger });
    const resultado = await bot.ronda({ forcarResumo: argv.includes('--forcar') });
    logger.info('Ronda terminada.', resultado);
    await bot.parar();
    return 0;
  }

  const bot = await criarBot(config, { logger });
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
  const logger = criarLogger(process.env.LOG_NIVEL || 'info');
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
