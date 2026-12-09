'use strict';

/**
 * Orquestrador do bot MIP DOCUMENTOS.
 *
 * Liga as peças: Supabase → motor de risco → mensagens → grupo de WhatsApp,
 * e expõe uma API simples usada pelo servidor HTTP e pela Edge Function.
 */

const { chaveAviso, hojeISO } = require('./risco');
const { Planificador } = require('./planificador');
const { Comandos } = require('./comandos');
const { criarServidor } = require('./servidor');
const { CanalBaileys } = require('./canal-baileys');
const { CanalWebhook } = require('./canal-webhook');
const { EstadoSupabase } = require('./estado');
const { Flags } = require('./flags');
const { criarLogger } = require('./logger');

function criarCanal(config, deps) {
  if (config.canal === 'webhook') return new CanalWebhook({ config, logger: deps.logger, fetchImpl: deps.fetch });
  return new CanalBaileys({ config, logger: deps.logger, aoMensagem: deps.aoMensagem });
}

class Bot {
  constructor({ config, sb, logger, canal, flags, agora, fetchImpl }) {
    this.config = config;
    this.sb = sb;
    this.log = logger || criarLogger(config.logNivel);
    this.agora = agora || (() => new Date());
    this.ultimoEnvioEm = null;
    this.flags = flags || new Flags(config.dados);

    this.canal =
      canal ||
      criarCanal(config, {
        logger: this.log,
        fetch: fetchImpl,
        aoMensagem: (msg, sock) => this.aoMensagem(msg, sock),
      });

    this.estado = new EstadoSupabase(sb, { registarEnvios: config.envio.registarEnvios });
    this.plan = new Planificador({ sb, estado: this.estado, canal: this.canal, config, logger: this.log, agora: this.agora });
    this.comandos = new Comandos({
      planificador: this.plan,
      flags: this.flags,
      config,
      logger: this.log,
      agora: this.agora,
    });

    this.intervalo = null;
    this.servidor = null;
    this.aProcessar = false;
  }

  jid() {
    return this.canal.jid ? this.canal.jid() : this.config.grupo.jid || '';
  }

  grupoJid() {
    return this.jid();
  }

  pronto() {
    if (this.config.canal === 'webhook') return true;
    return Boolean(this.canal.pronto);
  }

  qrAtual() {
    return this.canal.ultimoQr || null;
  }

  estadoSessao() {
    const base = typeof this.canal.estadoSessao === 'function' ? this.canal.estadoSessao() : {};
    return {
      ...base,
      utilizador: this.canal.utilizador || null,
      pronto: Boolean(this.canal.pronto),
      ultimoQr: Boolean(this.canal.ultimoQr),
      tentativas: this.canal.tentativas || 0,
    };
  }

  /** Código de emparelhamento (sem QR) para ligar o número. */
  async pedirCodigoPareamento(numero) {
    if (this.config.canal === 'webhook') throw new Error('O emparelhamento só existe no canal baileys.');
    if (typeof this.canal.pedirCodigoPareamento !== 'function') throw new Error('Canal sem suporte a emparelhamento.');
    const { numeroParaPareamento } = require('./sessao');
    const limpo = numeroParaPareamento(numero);
    return this.canal.pedirCodigoPareamento(limpo);
  }

  /** Termina a sessão do WhatsApp e apaga as credenciais locais. */
  async terminarSessao() {
    if (typeof this.canal.terminarSessao !== 'function') throw new Error('O canal activo não tem sessão para terminar.');
    return this.canal.terminarSessao();
  }

  ultimoEnvio() {
    return this.ultimoEnvioEm;
  }

  async carregar() {
    return this.plan.resumoAtual();
  }

  resumoAtual() {
    return this.plan.resumoAtual();
  }

  async ronda(opcoes = {}) {
    if (this.aProcessar) return { ignorado: true, motivo: 'ronda em curso' };
    this.aProcessar = true;
    try {
      if (this.flags.obter('silenciado', false) && !opcoes.forcarResumo) {
        this.log.info('Avisos silenciados — ronda ignorada.');
        return { silenciado: true };
      }
      const resultado = await this.plan.executarRonda(opcoes);
      if (resultado.diarioEnviado) this.ultimoEnvioEm = new Date().toISOString();
      this.log.info(
        `Ronda concluída: diário=${resultado.diarioEnviado ? 'sim' : 'não'} · transições=${resultado.transicoes.length} · pedidos=${resultado.pedidos.length}`
      );
      return resultado;
    } finally {
      this.aProcessar = false;
    }
  }

  async enviarResumoAgora() {
    const envio = await this.plan.enviarResumo({ tipo: 'resumo_manual' });
    if (envio.enviados) this.ultimoEnvioEm = new Date().toISOString();
    return envio;
  }

  async listarGrupos() {
    if (this.config.canal === 'webhook') return [];
    if (!this.canal.pronto) throw new Error('WhatsApp ainda não está ligado (leia o QR code).');
    return this.canal.listarGrupos();
  }

  async definirGrupo(entrada) {
    const valor = String(entrada || '').trim();
    if (!valor) return this.grupoJid();
    let jid = valor;
    if (valor.includes('chat.whatsapp.com') && this.canal.jidDoConvite) {
      jid = await this.canal.jidDoConvite(valor);
    }
    if (this.canal.definirGrupo) this.canal.definirGrupo(jid);
    this.config.grupo.jid = jid;
    this.log.info(`Grupo de destino definido: ${jid}`);
    return jid;
  }

  /** Mensagens recebidas no WhatsApp (só comandos). */
  async aoMensagem(msg, sock) {
    try {
      if (!msg || !msg.message) return;
      const remoto = msg.key && msg.key.remoteJid ? msg.key.remoteJid : '';
      const deMim = Boolean(msg.key && msg.key.fromMe);
      if (!remoto.endsWith('@g.us')) return; // só grupos
      if (deMim) return;

      const texto = extrairTexto(msg);
      if (!texto || !/^!mip/i.test(texto.trim())) return;

      const grupoConfigurado = this.jid();
      if (grupoConfigurado && remoto !== grupoConfigurado) {
        this.log.debug?.(`Comando ignorado: grupo ${remoto} não é o grupo autorizado.`);
        return;
      }
      if (!grupoConfigurado && this.config.grupo.autoDetectar) {
        // Primeiro grupo onde se fala com o bot passa a ser o grupo de serviço.
        await this.definirGrupo(remoto);
      }

      const remetente = msg.key.participant || msg.participant || '';
      const resposta = await this.comandos.tratar({
        texto,
        remetente,
        grupoJid: remoto,
        grupoNome: msg.pushName || '',
      });
      if (resposta) {
        const destino = remoto;
        if (sock && typeof sock.sendMessage === 'function') await sock.sendMessage(destino, { text: resposta });
        else await this.canal.enviar(destino, resposta);
      }
    } catch (e) {
      this.log.error('Falha ao tratar mensagem:', e.message);
    }
  }

  /** Corre sempre que a ligação ao WhatsApp abre (arranque e reconexões). */
  async aoLigar() {
    const numero = this.config.grupo.convite;
    // 1. Resolver o JID do grupo a partir do link de convite.
    if (numero && !this.jid()) {
      try {
        const jid = await this.canal.jidDoConvite(numero);
        if (jid) await this.definirGrupo(jid);
      } catch (e) {
        this.log.warn('Não foi possível resolver o link do grupo:', e.message);
      }
    }
    // 2. Confirmar que o grupo está acessível e guardar o nome.
    if (this.jid() && typeof this.canal.infoGrupo === 'function') {
      try {
        const info = await this.canal.infoGrupo(this.jid());
        this.grupoInfo = info;
        this.log.info(`Grupo de destino: ${info.nome} (${info.membros} membros).`);
      } catch (e) {
        this.log.warn(`Sem acesso ao grupo ${this.jid()}:`, e.message);
        this.grupoInfo = { jid: this.jid(), erro: e.message };
      }
    }
    // 3. Memória do grupo na base de dados (sobrevive a reinícios).
    if (this.estado && typeof this.estado.registarGrupo === 'function' && this.jid()) {
      try {
        await this.estado.registarGrupo({ jid: this.jid(), nome: this.grupoInfo ? this.grupoInfo.nome : this.config.grupo.nome });
      } catch (e) {
        this.log.debug('Grupo não registado na base de dados:', e.message);
      }
    }
  }

  /** Arranca ligação, agendador e servidor HTTP. */
  async iniciar() {
    this.log.info(`A iniciar bot MIP DOCUMENTOS (canal: ${this.config.canal})…`);

    if (this.config.canal === 'baileys') {
      if (typeof this.canal.definirAoAbrir === 'function') {
        this.canal.definirAoAbrir(() => {
          this.aoLigar().catch((e) => this.log.warn('Pós-ligação:', e.message));
        });
      }
      await this.canal.ligar((qr) => {
        this.log.info('QR disponível em /api/qr (ou na página do painel).');
        if (qr) this.log.debug('QR dataURL gerado.');
      });
      // Com sessão já existente, a ligação abre em segundos; sem ela, aguarda leitura.
      await esperarAte(() => this.canal.pronto, 15000);
      if (this.canal.pronto) await this.aoLigar();
    }

    if (this.config.servidor.expor) {
      this.servidor = criarServidor({ bot: this, config: this.config, logger: this.log });
      await new Promise((resolve, reject) => {
        this.servidor.once('error', reject);
        this.servidor.listen(this.config.servidor.porta, '0.0.0.0', resolve);
      });
      this.log.info(`Painel do bot em http://0.0.0.0:${this.config.servidor.porta}`);
    }

    const minutos = Math.max(1, this.config.horario.intervaloMin);
    this.intervalo = setInterval(() => {
      this.ronda().catch((e) => this.log.error('Ronda agendada falhou:', e.message));
    }, minutos * 60000);
    if (this.intervalo.unref) this.intervalo.unref();

    // Primeira ronda após estabilizar a ligação.
    setTimeout(() => {
      this.ronda().catch((e) => this.log.error('Primeira ronda falhou:', e.message));
    }, 8000);

    return this;
  }

  async parar() {
    if (this.intervalo) clearInterval(this.intervalo);
    this.intervalo = null;
    if (this.servidor) {
      await new Promise((resolve) => this.servidor.close(resolve));
      this.servidor = null;
    }
    if (this.canal && this.canal.desligar) await this.canal.desligar();
    this.log.info('Bot parado.');
  }
}

function extrairTexto(msg) {
  const m = msg.message || {};
  return (
    (m.conversation) ||
    (m.extendedTextMessage && m.extendedTextMessage.text) ||
    (m.imageMessage && m.imageMessage.caption) ||
    (m.videoMessage && m.videoMessage.caption) ||
    (m.buttonsResponseMessage && m.buttonsResponseMessage.selectedButtonId) ||
    (m.listResponseMessage && m.listResponseMessage.title) ||
    ''
  );
}

function esperarAte(condicao, limiteMs = 15000, passoMs = 300) {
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

async function criarBot(config, deps = {}) {
  const { criarCliente } = require('./supabase');
  const logger = deps.logger || criarLogger(config.logNivel);
  const sb = deps.sb || criarCliente({ url: config.supabase.url, serviceKey: config.supabase.serviceKey, fetch: deps.fetch });
  const bot = new Bot({ config, sb, logger, canal: deps.canal, flags: deps.flags, agora: deps.agora, fetchImpl: deps.fetch });
  return bot;
}

module.exports = { Bot, criarBot, extrairTexto, esperarAte, chaveAviso, hojeISO };
