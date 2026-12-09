'use strict';

/**
 * Configuração do bot de WhatsApp — lida do ambiente (ficheiro .env ou variáveis
 * do serviço). Nada de segredos no código nem no repositório.
 */

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');

/** Carregador de .env minimalista (sem dependências). */
function carregarEnv(ficheiro = path.join(RAIZ, '.env')) {
  if (!fs.existsSync(ficheiro)) return {};
  const lido = {};
  for (const linha of fs.readFileSync(ficheiro, 'utf8').split(/\r?\n/)) {
    const s = linha.trim();
    if (!s || s.startsWith('#')) continue;
    const i = s.indexOf('=');
    if (i < 1) continue;
    const chave = s.slice(0, i).trim();
    let valor = s.slice(i + 1).trim();
    if ((valor.startsWith('"') && valor.endsWith('"')) || (valor.startsWith("'") && valor.endsWith("'"))) {
      valor = valor.slice(1, -1);
    }
    if (!(chave in process.env)) process.env[chave] = valor;
    lido[chave] = valor;
  }
  return lido;
}

function bool(valor, porOmissao = false) {
  if (valor === undefined || valor === null || valor === '') return porOmissao;
  return /^(1|true|sim|yes|on)$/i.test(String(valor).trim());
}

function numero(valor, porOmissao) {
  const n = Number(valor);
  return Number.isFinite(n) ? n : porOmissao;
}

/** Normaliza uma lista separada por vírgulas. */
function lista(valor) {
  return String(valor || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Aceita "258841234567", "+258 84 123 4567" ou "258841234567@s.whatsapp.net"
 * e devolve o JID do WhatsApp.
 */
function paraJid(entrada) {
  const s = String(entrada || '').trim();
  if (!s) return '';
  if (s.includes('@')) return s;
  const digitos = s.replace(/[^\d]/g, '');
  if (!digitos) return '';
  return `${digitos}@s.whatsapp.net`;
}

/** Aceita um link de convite de grupo ou o próprio JID. */
function paraJidGrupo(entrada) {
  const s = String(entrada || '').trim();
  if (!s) return '';
  if (s.includes('@g.us')) return s;
  return '';
}

/** Caminhos relativos passam a absolutos a partir da pasta do bot (independe do cwd). */
function caminhoAbsoluto(valor, porOmissao) {
  if (!valor) return porOmissao;
  const texto = String(valor).trim();
  if (!texto) return porOmissao;
  return path.isAbsolute(texto) ? texto : path.resolve(RAIZ, texto);
}

/**
 * Configuração sem exigir Supabase — para comandos locais (--sessao,
 * --terminar-sessao) que não falam com a base de dados.
 */
function carregarConfigLocal(env = process.env) {
  try {
    return carregarConfig(env);
  } catch {
    const data = carregarEnvCompleto(env);
    return {
      supabase: { url: String(data.SUPABASE_URL || ''), serviceKey: data.SUPABASE_SERVICE_ROLE_KEY || '' },
      sessao: caminhoAbsoluto(data.WHATSAPP_SESSAO_DIR, path.join(RAIZ, 'sessao')),
      dados: caminhoAbsoluto(data.WHATSAPP_DIR_DADOS, path.join(RAIZ, 'dados')),
      logs: caminhoAbsoluto(data.WHATSAPP_DIR_LOGS, path.join(RAIZ, 'logs')),
      canal: data.WHATSAPP_CANAL || 'baileys',
      logNivel: data.LOG_NIVEL || 'info',
      grupo: { jid: '', nome: '', convite: '', autoDetectar: false },
      admins: [],
      comandos: false,
      horario: { horaAlerta: 8, minHorasDiario: 20, intervaloMin: 5 },
      envio: { linkPainel: '', maxDetalhes: 8, registarEnvios: false },
      pareamento: { numero: '', esperar: false },
      servidor: { porta: 3001, expor: false, token: '' },
      webhook: { url: '', token: '' },
    };
  }
}

function carregarConfig(env = process.env) {
  const data = carregarEnvCompleto(env);

  const config = {
    supabase: {
      url: String(data.SUPABASE_URL || '').replace(/\/+$/, ''),
      serviceKey: data.SUPABASE_SERVICE_ROLE_KEY || '',
    },
    grupo: {
      jid: paraJidGrupo(data.WHATSAPP_GRUPO_JID),
      nome: data.WHATSAPP_GRUPO_NOME || '',
      convite: data.WHATSAPP_GRUPO_CONVITE || '',
      autoDetectar: bool(data.WHATSAPP_GRUPO_AUTODETECTAR, false),
    },
    canal: data.WHATSAPP_CANAL || 'baileys', // baileys | webhook
    webhook: {
      url: data.WHATSAPP_WEBHOOK_URL || '',
      token: data.WHATSAPP_WEBHOOK_TOKEN || '',
    },
    sessao: caminhoAbsoluto(data.WHATSAPP_SESSAO_DIR, path.join(RAIZ, 'sessao')),
    admins: lista(data.WHATSAPP_ADMIN_NUMEROS).map(paraJid),
    comandos: bool(data.WHATSAPP_COMANDOS, true),
    horario: {
      horaAlerta: numero(data.WHATSAPP_HORA_ALERTA, 8), // 0-23, hora de Maputo
      minHorasDiario: numero(data.WHATSAPP_MIN_HORAS_DIARIO, 20),
      intervaloMin: numero(data.WHATSAPP_INTERVALO_MIN, 5),
    },
    envio: {
      linkPainel: data.WHATSAPP_LINK_PAINEL || '',
      maxDetalhes: numero(data.WHATSAPP_MAX_DETALHES, 8),
      registarEnvios: bool(data.WHATSAPP_REGISTAR_ENVIOS, true),
    },
    // Emparelhamento inicial por número (código de 8 dígitos) em vez do QR.
    pareamento: {
      numero: String(data.WHATSAPP_PAREAMENTO_NUMERO || '').replace(/[^\d]/g, ''),
      esperar: bool(data.WHATSAPP_PAREAMENTO_ESPERAR, false),
    },
    // Fuso usado nos horários das mensagens.
    fuso: data.WHATSAPP_FUSO || 'Africa/Maputo',
    servidor: {
      porta: numero(data.WHATSAPP_PORTA, 3001),
      expor: bool(data.WHATSAPP_SERVIDOR, true),
      token: data.WHATSAPP_PAINEL_TOKEN || '',
    },
    logNivel: data.LOG_NIVEL || 'info',
    dados: caminhoAbsoluto(data.WHATSAPP_DIR_DADOS, path.join(RAIZ, 'dados')),
    logs: caminhoAbsoluto(data.WHATSAPP_DIR_LOGS, path.join(RAIZ, 'logs')),
  };

  if (!config.supabase.url || !config.supabase.serviceKey) {
    throw new Error(
      'Faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY. Copie automation/whatsapp/.env.example para .env e preencha.'
    );
  }
  if (config.canal === 'webhook' && !config.webhook.url) {
    throw new Error('WHATSAPP_CANAL=webhook exige WHATSAPP_WEBHOOK_URL.');
  }
  return config;
}

function carregarEnvCompleto(env = process.env) {
  // Preenche process.env com o .env (sem sobrepor o que já existe) e devolve tudo.
  carregarEnv(path.join(RAIZ, '.env'));
  return { ...env };
}

module.exports = { carregarConfig, carregarConfigLocal, carregarEnv, paraJid, paraJidGrupo, bool, numero, lista, caminhoAbsoluto, RAIZ };
