'use strict';

/**
 * Canal WhatsApp por sessão de telemóvel (biblioteca Baileys).
 *
 * Liga um número de WhatsApp já existente — ideal para funcionar com o grupo
 * interno da empresa, que normalmente não é acessível pela API oficial.
 * A sessão fica guardada em disco (WHATSAPP_SESSAO_DIR), por isso só é preciso
 * ler o QR code (ou usar o código de 8 dígitos) uma vez.
 *
 * Funcionalidades preparadas para uso contínuo:
 *  - reconexão automática com espera progressiva;
 *  - emparelhamento por código de 8 dígitos (sem QR, útil em servidor);
 *  - estado da sessão exposto ao painel (/health, /api/qr);
 *  - envio de texto e de ficheiros ao grupo;
 *  - desligar/religar sem perder a sessão.
 *
 * A biblioteca é carregada de forma dinâmica: o resto do bot (testes, webhook)
 * continua a funcionar sem ela instalada.
 */

const fs = require('node:fs');
const path = require('node:path');
const sessao = require('./sessao');

const TENTATIVAS_LIGACAO = 8;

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
    this.aLigar = null;
    this.pareamento = null; // { numero, codigo, pedidoEm }
    this.ultimoErro = null;
  }

  jid() {
    return this.grupoJid;
  }

  definirGrupo(jid) {
    this.grupoJid = jid;
  }

  /** Resumo da sessão em disco (para o painel). */
  estadoSessao() {
    return {
      ...sessao.estadoSessao(this.config.sessao),
      pronto: this.pronto,
      utilizador: this.utilizador,
      tentativas: this.tentativas,
      ultimoErro: this.ultimoErro,
      pareamento: this.pareamento ? { numero: this.pareamento.numero, pedidoEm: this.pareamento.pedidoEm, codigoDisponivel: Boolean(this.pareamento.codigo) } : null,
    };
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

  /**
   * Liga ao WhatsApp.
   * @param {function} [aoMostrarQr] recebe o texto do QR code
   */
  async ligar(aoMostrarQr) {
    if (this.aLigar) return this.aLigar;
    this.aLigar = this._ligar(aoMostrarQr).finally(() => {
      this.aLigar = null;
    });
    return this.aLigar;
  }

  async _ligar(aoMostrarQr) {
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
        this.ultimoErro = null;
        this.pareamento = null;
        this.utilizador = sock.user ? sock.user.id : null;
        this.log.info(`WhatsApp ligado${this.utilizador ? ` como ${this.utilizador}` : ''}.`);
        this.aoLigado();
      }
      if (connection === 'close') {
        this.pronto = false;
        const codigo = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output
          ? lastDisconnect.error.output.statusCode
          : null;
        const sessaoInvalida = codigo === (lib.DisconnectReason && lib.DisconnectReason.loggedOut);
        this.ultimoErro = `ligação fechada (código ${codigo || 'desconhecido'})`;
        this.log.warn(`Ligação WhatsApp fechada (código ${codigo || 'desconhecido'}).`);
        if (this.desligado || sessaoInvalida) {
          if (sessaoInvalida) {
            this.log.error('Sessão terminada no telemóvel. Apague a pasta de sessão (ou use o painel) e volte a ligar.');
          }
          return;
        }
        this.tentativas += 1;
        if (this.tentativas > TENTATIVAS_LIGACAO) {
          this.log.error('Demasiadas tentativas de ligação. A aguardar intervenção.');
          return;
        }
        const espera = Math.min(30000, 2000 * this.tentativas);
        this.log.info(`Nova tentativa em ${Math.round(espera / 1000)}s…`);
        const t = setTimeout(() => {
          this.ligar().catch((e) => this.log.error('Falha ao religar:', e.message));
        }, espera);
        if (t.unref) t.unref();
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

  /** Chamado quando a ligação abre (usado pelo bot para resolver o grupo). */
  definirAoAbrir(callback) {
    this.aoLigado = callback || (() => {});
  }

  aoLigado() {
    if (typeof this._aoLigado === 'function') this._aoLigado();
  }

  /**
   * Emparelhamento por número (código de 8 dígitos) — sem QR code.
   * O código é devolvido ao chamador para mostrar ao utilizador.
   * @param {string} numero número com indicativo, ex.: "258841234567"
   */
  async pedirCodigoPareamento(numero) {
    const limpo = sessao.numeroParaPareamento(numero);
    if (this.pronto) throw new Error('O WhatsApp já está ligado.');
    if (sessao.temCredenciais(this.config.sessao)) {
      throw new Error('Já existe uma sessão guardada. Apague-a primeiro (painel → Terminar sessão) para emparelhar outro número.');
    }
    if (!this.sock) await this.ligar();
    // A Baileys só aceita pedir o código quando não há credenciais.
    const codigo = await this.sock.requestPairingCode(limpo);
    // A ligação pode ainda não expor `sock` em alguns ambientes; validar antes de usar.
    if (!codigo) throw new Error('A Baileys não devolveu um código de emparelhamento. Tente novamente ou use o QR code.');
    this.pareamento = { numero: limpo, codigo, pedidoEm: new Date().toISOString() };
    this.log.info(`Código de emparelhamento gerado para +${limpo}.`);
    return { numero: limpo, codigo };
  }

  /** Lista os grupos de que o número faz parte (para descobrir o JID). */
  async listarGrupos() {
    if (!this.sock || !this.pronto) throw new Error('WhatsApp ainda não está ligado (leia o QR code ou use o código de emparelhamento).');
    const grupos = await this.sock.groupFetchAllParticipating();
    return Object.values(grupos).map((g) => ({ jid: g.id, nome: g.subject, participantes: (g.participants || []).length }));
  }

  /** Resolve um link de convite (https://chat.whatsapp.com/XXXX) para JID. */
  async jidDoConvite(link) {
    if (!this.sock || !this.pronto) throw new Error('WhatsApp ainda não está ligado.');
    const codigo = String(link || '').split('/').pop();
    if (!codigo) throw new Error('Link de convite inválido.');
    const info = await this.sock.groupGetInviteInfo(codigo);
    return info && info.id ? info.id : '';
  }

  /** Metadados de um grupo (nome, número de membros). */
  async infoGrupo(jid) {
    if (!this.sock || !this.pronto) throw new Error('WhatsApp ainda não está ligado.');
    const meta = await this.sock.groupMetadata(jid);
    return {
      jid: meta.id,
      nome: meta.subject,
      membros: (meta.participants || []).length,
      descricao: meta.desc || '',
    };
  }

  async enviar(destino, texto) {
    if (!this.sock) throw new Error('Canal WhatsApp (Baileys) ainda não ligado.');
    const jid = destino || this.grupoJid;
    if (!jid) throw new Error('Nenhum grupo de destino configurado.');
    if (!this.pronto) throw new Error('WhatsApp desligado — não foi possível enviar a mensagem.');
    return this.sock.sendMessage(jid, { text: String(texto || '') });
  }

  async enviarFicheiro(destino, caminho, legenda) {
    if (!this.sock || !this.pronto) throw new Error('WhatsApp desligado — não foi possível enviar o ficheiro.');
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

  /** Termina a sessão no servidor e apaga as credenciais locais. */
  async terminarSessao() {
    try {
      if (this.sock && typeof this.sock.logout === 'function') await this.sock.logout();
    } catch (e) {
      this.log.warn('Logout remoto falhou:', e.message);
    }
    await this.desligar();
    const apagados = sessao.eliminarSessao(this.config.sessao);
    this.utilizador = null;
    this.ultimoQr = null;
    this.pareamento = null;
    this.desligado = false;
    this.tentativas = 0;
    this.log.info(`Sessão terminada (${apagados} ficheiro(s) apagados).`);
    return apagados;
  }
}

module.exports = { CanalBaileys };
