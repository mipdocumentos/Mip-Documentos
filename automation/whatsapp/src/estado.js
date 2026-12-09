'use strict';

/**
 * Estado persistido no Supabase (sobrevive a reinícios e corre na nuvem).
 *
 * Tabelas (ver supabase/migrations/20261209000100_whatsapp_bot.sql):
 *   whatsapp_avisos    — último estado conhecido de cada documento (evita repetir avisos)
 *   whatsapp_envios    — histórico de mensagens enviadas ao grupo
 *   whatsapp_pedidos   — fila de avisos instantâneos vinda do painel (trigger na base de dados)
 *   whatsapp_grupos    — grupos autorizados e respectiva configuração
 */

const { chaveAviso } = require('./risco');

const TABELAS = {
  avisos: 'whatsapp_avisos',
  envios: 'whatsapp_envios',
  pedidos: 'whatsapp_pedidos',
  grupos: 'whatsapp_grupos',
};

class EstadoSupabase {
  constructor(cliente, opcoes = {}) {
    if (!cliente) throw new Error('EstadoSupabase: cliente Supabase em falta.');
    this.sb = cliente;
    this.registarEnvios = opcoes.registarEnvios !== false;
  }

  /** Mapa id-do-documento → registo de aviso. */
  async carregarAvisos() {
    const linhas = await this.sb.seleccionar(
      TABELAS.avisos,
      'select=documento_id,vencimento,estado,chave,ultimo_aviso_em&limit=5000'
    );
    const mapa = new Map();
    for (const l of Array.isArray(linhas) ? linhas : []) {
      mapa.set(Number(l.documento_id), l);
    }
    return mapa;
  }

  /** Grava (upsert) um lote de estados. */
  async gravarAvisos(registos) {
    if (!registos || !registos.length) return;
    const agora = new Date().toISOString();
    const payload = registos.map((r) => ({
      documento_id: r.documento_id,
      vencimento: r.vencimento || null,
      estado: r.estado,
      chave: r.chave || chaveAviso(r),
      ultimo_aviso_em: r.ultimo_aviso_em || agora,
      actualizado_em: agora,
    }));
    await this.sb.upsert(TABELAS.avisos, payload, 'documento_id');
  }

  async registarEnvio(registo) {
    if (!this.registarEnvios) return;
    await this.sb.inserir(TABELAS.envios, {
      tipo: registo.tipo,
      grupo_jid: registo.grupo_jid || null,
      referencia: registo.referencia || null,
      mensagem: String(registo.mensagem || '').slice(0, 6000),
      contagem_vermelho: registo.contagem ? registo.contagem.red : null,
      contagem_laranja: registo.contagem ? registo.contagem.orange : null,
      contagem_amarelo: registo.contagem ? registo.contagem.yellow : null,
      enviado_em: new Date().toISOString(),
    });
  }

  /** Pedidos de envio imediato ainda não processados (vindos do painel). */
  async pedidosPendentes(limite = 10) {
    const linhas = await this.sb.seleccionar(
      TABELAS.pedidos,
      `select=*&processado_em=is.null&order=created_at.asc&limit=${Number(limite) || 10}`
    );
    return Array.isArray(linhas) ? linhas : [];
  }

  async marcarPedidoProcessado(id, erro) {
    await this.sb.actualizar(TABELAS.pedidos, `id=eq.${encodeURIComponent(id)}`, {
      processado_em: new Date().toISOString(),
      erro: erro ? String(erro).slice(0, 500) : null,
    });
  }

  async gruposConfigurados() {
    const linhas = await this.sb.seleccionar(
      TABELAS.grupos,
      'select=*&activo=is.true&order=created_at.asc'
    );
    return Array.isArray(linhas) ? linhas : [];
  }

  /** Guarda (ou reactiva) o grupo detectado, para sobreviver a reinícios. */
  async registarGrupo({ jid, nome }) {
    if (!jid) return null;
    const registo = {
      jid,
      nome: nome || null,
      activo: true,
      ultima_deteccao_em: new Date().toISOString(),
    };
    return this.sb.upsert(TABELAS.grupos, registo, 'jid');
  }
}

/** Estado em memória — usado nos testes e quando não há Supabase configurado. */
class EstadoMemoria {
  constructor() {
    this.avisos = new Map();
    this.envios = [];
    this.pedidos = [];
  }
  async carregarAvisos() {
    return new Map(this.avisos);
  }
  async gravarAvisos(registos) {
    for (const r of registos || []) {
      this.avisos.set(Number(r.documento_id), {
        documento_id: Number(r.documento_id),
        vencimento: r.vencimento || null,
        estado: r.estado,
        chave: r.chave || chaveAviso(r),
        ultimo_aviso_em: r.ultimo_aviso_em || new Date().toISOString(),
      });
    }
  }
  async registarEnvio(registo) {
    this.envios.push({ ...registo, enviado_em: new Date().toISOString() });
  }
  async pedidosPendentes() {
    return this.pedidos.filter((p) => !p.processado_em);
  }
  async marcarPedidoProcessado(id, erro) {
    const p = this.pedidos.find((x) => x.id === id);
    if (p) {
      p.processado_em = new Date().toISOString();
      p.erro = erro || null;
    }
  }
  async gruposConfigurados() {
    return [];
  }
  async registarGrupo(registo) {
    this.grupos = this.grupos || [];
    this.grupos.push(registo);
    return registo;
  }
}

module.exports = { EstadoSupabase, EstadoMemoria, TABELAS };
