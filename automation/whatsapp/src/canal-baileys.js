'use strict';

/**
 * Canal WhatsApp por sessão de telemóvel (biblioteca Baileys).
 *
 * Liga um número de WhatsApp já existente — ideal para funcionar com o grupo
 * interno da empresa, que normalmente não é acessível pela API oficial.
 * A sessão fica guardada em disco (WHATSAPP_SESSAO_DIR), por isso só é preciso
 * ler o QR code uma vez.
 *
 * A biblioteca é carregada de forma dinâmica: o resto do bot (testes, webhook)
 * continua a funcionar sem ela instalada.
 */

const fs = require('node:fs');
const path = require('node:path');

const TENTATIVAS_LIGACAO = 6;

class CanalBaileys {
  constructor({ config, logger = console, aoMensagem } = {}) {
    this.config = config;
    this.log = logger;
    this.aoMensagem = aoMensagem || (() => {});
    this.sock = null;
    this.pronto = false;
    this.grupoJid = config.grupo && config.grupo.jid ? config.grupo.jid : '';
    this.desligado = false;
    this.tentativas = 0;
    this.ultimoQr = null;
    this.utilizador = null;
    this.aoMostrarQr = null;
    this.lib = null;
  }

  jid() {
    return this.grupoJid;
  }

  definirGrupo(jid) {
    this.grupoJid = jid;
  }

  /**
   * Carrega a biblioteca. A versão 7 é ESM: o objecto devolvido pelo `import()`
   * traz o módulo em `default`, mas os símbolos também podem vir no topo.
   */
  async carregarBiblioteca() {
    if (this.lib) return this.lib;
    let mod;
    try {
      mod = await import('@whiskeysockets/baileys');
    } catch (e) {
      try {
        mod = require('@whiskeysockets/baileys');
      } catch {
        throw new Error(
          `Baileys não está instalado (${e.message}). Execute \`npm install\` em automation/whatsapp/ ou use WHATSAPP_CANAL=webhook.`
        );
      }
    }
    const raiz = mod && mod.default ? mod.default : mod;
    const lib = {
      makeWASocket: mod.makeWASocket || raiz.makeWASocket,
      useMultiFileAuthState: mod.useMultiFileAuthState || raiz.useMultiFileAuthState,
      fetchLatestBaileysVersion: mod.fetchLatestBaileysVersion || raiz.fetchLatestBaileysVersion,
      DisconnectReason: mod.DisconnectReason || raiz.DisconnectReason || {},
      Browsers: mod.Browsers || raiz.Browsers,
    };
    if (typeof lib.makeWASocket !== 'function' || typeof lib.useMultiFileAuthState !== 'function') {
      throw new Error('Baileys: exportações inesperadas (makeWASocket/useMultiFileAuthState).');
    }
    this.lib = lib;
    return lib;
  }

  async ligar(aoMostrarQr) {
    this.aoMostrarQr = aoMostrarQr || this.aoMostrarQr;
    const lib = await this.carregarBiblioteca();
    const pino = (() => {
      try {
        return require('pino');
      } catch {
        return null;
      }
    })();

    fs.mkdirSync(this.config.sessao, { recursive: true });
    const { state, saveCreds } = await lib.useMultiFileAuthState(this.config.sessao);
    const versao = lib.fetchLatestBaileysVersion ? await lib.fetchLatestBaileysVersion() : undefined;

    const sock = lib.makeWASocket({
      version: versao ? versao.version : undefined,
      auth: state,
      logger: pino ? pino({ level: 'silent' }) : undefined,
      printQRInTerminal: false,
      markOnlineOnConnect: true,
      syncFullHistory: false,
      browser: lib.Browsers ? lib.Browsers.ubuntu('MIP Documentos') : undefined,
    });
    this.sock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (actualizacao) => {
      const { connection, lastDisconnect, qr } = actualizacao;
      if (qr) {
        this.ultimoQr = qr;
        this.log.info('QR code recebido — leia com WhatsApp → Dispositivos ligados.');
        if (this.aoMostrarQr) this.aoMostrarQr(qr);
      }
      if (connection === 'open') {
        this.pronto = true;
        this.tentativas = 0;
        this.ultimoQr = null;
        this.utilizador = sock.user ? sock.user.id : null;
        this.log.info(`WhatsApp ligado${this.utilizador ? ` como ${this.utilizador}` : ''}.`);
      }
      if (connection === 'close') {
        this.pronto = false;
        const codigo = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output
          ? lastDisconnect.error.output.statusCode
          : null;
        const sessaoInvalida = codigo === (lib.DisconnectReason && lib.DisconnectReason.loggedOut);
        this.log.warn(`Ligação WhatsApp fechada (código ${codigo || 'desconhecido'}).`);
        if (this.desligado || sessaoInvalida) {
          if (sessaoInvalida) {
            this.log.error('Sessão terminada no telemóvel. Apague a pasta de sessão e volte a ler o QR code.');
          }
          return;
        }
        this.tentativas += 1;
        if (this.tentativas > TENTATIVAS_LIGACAO) {
          this.log.error('Demasiadas tentativas de ligação. A aguardar intervenção.');
          return;
        }
        setTimeout(() => {
          this.ligar().catch((e) => this.log.error('Falha ao religar:', e.message));
        }, Math.min(30000, 2000 * this.tentativas));
      }
    });

    sock.ev.on('messages.upsert', (evento) => {
      for (const msg of (evento && evento.messages) || []) {
        try {
          this.aoMensagem(msg, this);
        } catch (e) {
          this.log.warn('Mensagem ignorada:', e.message);
        }
      }
    });

    return sock;
  }

  /** Lista os grupos de que o número faz parte (para descobrir o JID). */
  async listarGrupos() {
    if (!this.sock) throw new Error('WhatsApp ainda não está ligado.');
    const grupos = await this.sock.groupFetchAllParticipating();
    return Object.values(grupos).map((g) => ({ jid: g.id, nome: g.subject, participantes: (g.participants || []).length }));
  }

  /** Resolve um link de convite (https://chat.whatsapp.com/XXXX) para JID. */
  async jidDoConvite(link) {
    if (!this.sock) throw new Error('WhatsApp ainda não está ligado.');
    const codigo = String(link || '').split('/').pop();
    if (!codigo) throw new Error('Link de convite inválido.');
    const info = await this.sock.groupGetInviteInfo(codigo);
    return info && info.id ? info.id : '';
  }

  async enviar(destino, texto) {
    if (!this.sock) throw new Error('Canal WhatsApp (Baileys) ainda não ligado.');
    const jid = destino || this.grupoJid;
    if (!jid) throw new Error('Nenhum grupo de destino configurado.');
    return this.sock.sendMessage(jid, { text: String(texto || '') });
  }

  async enviarFicheiro(destino, caminho, legenda) {
    if (!this.sock) throw new Error('Canal WhatsApp (Baileys) ainda não ligado.');
    const jid = destino || this.grupoJid;
    const conteudo = fs.readFileSync(path.resolve(caminho));
    return this.sock.sendMessage(jid, { document: conteudo, fileName: path.basename(caminho), caption: legenda || '' });
  }

  async desligar() {
    this.desligado = true;
    this.pronto = false;
    if (this.sock && typeof this.sock.end === 'function') {
      try {
        await this.sock.end(undefined);
      } catch {
        /* ignorado */
      }
    }
  }
}

module.exports = { CanalBaileys };
