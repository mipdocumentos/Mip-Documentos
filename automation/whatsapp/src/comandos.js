'use strict';

/**
 * Comandos aceites no grupo de WhatsApp.
 *
 *   !mip estado     — resumo do estado actual
 *   !mip enviar     — envio imediato do resumo ao grupo
 *   !mip pendentes  — lista detalhada
 *   !mip grupo      — identificador deste grupo
 *   !mip silenciar  — desactivar avisos automáticos
 *   !mip ativar     — reactivar avisos
 *   !mip ajuda      — lista de comandos
 *
 * Só gestores (WHATSAPP_ADMIN_NUMEROS) podem executar comandos que enviam
 * mensagens ou alteram a configuração. `!mip estado`, `pendentes` e `grupo`
 * funcionam para qualquer membro do grupo autorizado.
 */

const msgs = require('./mensagens');

const COMANDOS_PUBLICOS = new Set(['estado', 'pendentes', 'grupo', 'ajuda', 'help']);
const COMANDOS_GESTOR = new Set(['enviar', 'silenciar', 'silenciar', 'ativar', 'activar', 'config']);

/** Extrai "!mip estado" → "estado". Devolve null se não for um comando. */
function interpretar(texto) {
  const s = String(texto || '').trim();
  const m = /^!mip(?:\s+([a-zçãéíóúâêô]+))?/i.exec(s);
  if (!m) return null;
  return (m[1] || 'ajuda').toLowerCase();
}

class Comandos {
  /**
   * @param {object} deps
   * @param {object} deps.planificador Planificador
   * @param {object} deps.flags         Flags | FlagsMemoria
   * @param {object} deps.config
   * @param {function} [deps.autorizado] (numeroJid) => boolean
   * @param {object} [deps.logger]
   * @param {function} [deps.agora]
   */
  constructor({ planificador, flags, config, autorizado, logger = console, agora = () => new Date() }) {
    this.plan = planificador;
    this.flags = flags;
    this.config = config;
    this.log = logger;
    this.agora = agora;
    this.autorizado = autorizado || ((jid) => esAdmin(config, jid));
  }

  /** Trata uma mensagem recebida. Devolve a resposta (texto) ou null. */
  async tratar({ texto, remetente, grupoJid, grupoNome }) {
    const comando = interpretar(texto);
    if (!comando) return null;
    if (!this.config.comandos) return null;

    const publico = this.autorizado(remetente, grupoJid);
    if (!publico) {
      return '🔒 Este comando é reservado a gestores do MIP DOCUMENTOS.';
    }
    if (COMANDOS_GESTOR.has(comando) && !esAdmin(this.config, remetente)) {
      return '🔒 Apenas gestores podem executar esse comando.';
    }

    switch (comando) {
      case 'estado': {
        const r = await this.plan.resumoAtual();
        return msgs.alertaVencimentos(r, {
          agora: this.agora(),
          linkPainel: this.config.envio.linkPainel,
          maxDetalhes: 5,
        });
      }
      case 'pendentes': {
        const r = await this.plan.resumoAtual();
        return msgs.listaPendentes(r, { agora: this.agora() });
      }
      case 'enviar': {
        const envio = await this.plan.enviarResumo({ tipo: 'resumo_manual' });
        return envio.enviados ? `✅ Resumo enviado ao grupo.\n\n${envio.mensagem}` : '⚠️ Não foi possível enviar: nenhum grupo configurado.';
      }
      case 'grupo': {
        return [
          '📍 *Identificação do grupo*',
          `JID: \`${grupoJid || 'desconhecido'}\``,
          grupoNome ? `Nome: *${grupoNome}*` : '',
          '',
          'Copie o JID para WHATSAPP_GRUPO_JID (ou accepte a detecção automática).',
        ].filter(Boolean).join('\n');
      }
      case 'silenciar': {
        this.flags.definir('silenciado', true);
        return '🔕 Avisos automáticos desactivados. Comandos manuais continuam disponíveis.';
      }
      case 'ativar':
      case 'activar': {
        this.flags.definir('silenciado', false);
        return '🔔 Avisos automáticos reactivados.';
      }
      case 'config': {
        const f = this.flags.ler();
        const r = await this.plan.resumoAtual();
        return [
          '⚙️ *Configuração do bot*',
          `• Canal: ${this.config.canal}`,
          `• Grupo: \`${this.config.grupo.jid || '(detecção automática)'}\``,
          `• Hora do resumo diário: ${this.config.horario.horaAlerta}:00 (Maputo)`,
          `• Avisos automáticos: ${f.silenciado ? 'desligados' : 'ligados'}`,
          `• Documentos monitorizados: ${r.total}`,
        ].join('\n');
      }
      case 'ajuda':
      case 'help':
      default:
        return msgs.ajuda();
    }
  }
}

/** O remetente é gestor? */
function esAdmin(config, jid) {
  const admins = config && config.admins ? config.admins : [];
  const limpo = String(jid || '').split('@')[0].split(':')[0].replace(/[^\d]/g, '');
  return admins.some((a) => {
    const numero = String(a).split('@')[0].split(':')[0].replace(/[^\d]/g, '');
    return numero && numero === limpo;
  });
}

module.exports = { Comandos, interpretar, esAdmin, COMANDOS_PUBLICOS, COMANDOS_GESTOR };
