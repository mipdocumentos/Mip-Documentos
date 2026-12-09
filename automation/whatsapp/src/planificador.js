'use strict';

/**
 * Planificador: decide o que enviar ao grupo.
 *
 * 1. Resumo diário (alertas de vencimentos) — no máximo uma vez a cada N horas,
 *    a partir da hora configurada (hora de Maputo).
 * 2. Avisos de transição — quando um documento passa a expirado/crítico.
 * 3. Pedidos imediatos — documento actualizado/renovado no painel.
 */

const { hojeISO, horaLocal, resumo, classificar, normalizarDocumento, chaveAviso } = require('./risco');
const msgs = require('./mensagens');

const GRAVIDADE = { green: 0, yellow: 1, orange: 2, red: 3 };

function gravidade(chave) {
  return GRAVIDADE[chave] === undefined ? 0 : GRAVIDADE[chave];
}

/**
 * Já passaram as horas mínimas desde o último envio diário?
 * @returns {boolean}
 */
function deveEnviarDiario(ultimoEnvioISO, agora = new Date(), minHoras = 20, horaAlerta = 8) {
  const atual = horaLocal(agora);
  const horaAgora = Number(String(atual).slice(0, 2));
  if (Number.isFinite(horaAlerta) && horaAgora < horaAlerta) return false;
  if (!ultimoEnvioISO) return true;
  const anterior = new Date(ultimoEnvioISO);
  if (Number.isNaN(anterior.getTime())) return true;
  return agora.getTime() - anterior.getTime() >= minHoras * 3600000;
}

class Planificador {
  /**
   * @param {object} deps
   * @param {object} deps.sb            cliente Supabase (src/supabase.js)
   * @param {object} deps.estado        EstadoSupabase | EstadoMemoria
   * @param {object} deps.canal         canal com enviar(jid, texto)
   * @param {object} deps.config        configuração
   * @param {object} [deps.logger]
   * @param {function} [deps.agora]     injecção de relógio (testes)
   */
  constructor({ sb, estado, canal, config, logger = console, agora = () => new Date() }) {
    this.sb = sb;
    this.estado = estado;
    this.canal = canal;
    this.config = config;
    this.log = logger;
    this.agora = agora;
  }

  /** Destino das mensagens: grupo configurado ou grupos activos na base de dados. */
  async destinatarios() {
    if (this.config.grupo && this.config.grupo.jid) {
      return [{ jid: this.config.grupo.jid, nome: this.config.grupo.nome || 'grupo' }];
    }
    try {
      const grupos = await this.estado.gruposConfigurados();
      if (grupos && grupos.length) {
        return grupos.map((g) => ({ jid: g.jid, nome: g.nome || 'grupo' }));
      }
    } catch (e) {
      this.log.warn?.('Não foi possível ler grupos configurados:', e.message);
    }
    const detectado = this.canal && this.canal.jid ? this.canal.jid() : '';
    return detectado ? [{ jid: detectado, nome: 'grupo' }] : [];
  }

  async documentos() {
    const linhas = await this.sb.documentos();
    return (linhas || []).map(normalizarDocumento);
  }

  async resumoAtual() {
    const docs = await this.documentos();
    return resumo(docs, { hoje: hojeISO(this.agora()) });
  }

  async enviarParaTodos(texto, meta = {}) {
    const destinos = await this.destinatarios();
    if (!destinos.length) {
      this.log.warn?.('Sem grupo de WhatsApp configurado — mensagem não enviada.');
      return { enviados: 0, destinos: [] };
    }
    const resultados = [];
    for (const destino of destinos) {
      try {
        await this.canal.enviar(destino.jid, texto);
        resultados.push({ ...destino, ok: true });
      } catch (e) {
        this.log.error?.(`Falha ao enviar para ${destino.jid}:`, e.message);
        resultados.push({ ...destino, ok: false, erro: e.message });
      }
      try {
        if (resultados[resultados.length - 1].ok) {
          await this.estado.registarEnvio({ ...meta, grupo_jid: destino.jid, mensagem: texto });
        }
      } catch (e) {
        this.log.warn?.('Não foi possível registar o envio:', e.message);
      }
    }
    return { enviados: resultados.filter((r) => r.ok).length, destinos: resultados };
  }

  /** Envia o resumo de vencimentos (alerta diário). */
  async enviarResumo(opcoes = {}) {
    const r = opcoes.resumo || (await this.resumoAtual());
    const texto = msgs.alertaVencimentos(r, {
      agora: this.agora(),
      linkPainel: this.config.envio.linkPainel,
      maxDetalhes: this.config.envio.maxDetalhes,
    });
    const envio = await this.enviarParaTodos(texto, { tipo: opcoes.tipo || 'resumo_diario', contagem: r.contagem });
    conn_log(this.log, 'Resumo enviado', r.contagem);
    return { ...envio, resumo: r, mensagem: texto };
  }

  async ultimoEnvioDiario() {
    try {
      const linhas = await this.sb.seleccionar(
        'whatsapp_envios',
        "select=enviado_em&tipo=eq.resumo_diario&order=enviado_em.desc&limit=1"
      );
      if (Array.isArray(linhas) && linhas[0]) return linhas[0].enviado_em;
    } catch (e) {
      this.log.warn?.('Sem histórico de envios:', e.message);
    }
    return null;
  }

  /** Avalia transições de estado e envia aviso individual quando agrava. */
  async avisosDeTransicao(r, opcoes = {}) {
    const avisos = await this.estado.carregarAvisos();
    const primeiroCiclo = avisos.size === 0;
    const enviados = [];

    for (const doc of [...r.red, ...r.orange]) {
      const anterior = avisos.get(Number(doc.id));
      const chave = chaveAviso(doc);
      const agravou = !anterior || gravidade(doc.estado.chave) > gravidade(anterior.estado);
      const mudouData = anterior && anterior.vencimento !== doc.vencimento;
      if (primeiroCiclo && !opcoes.avisarNoPrimeiroCiclo) continue;
      if (!agravou && !(mudouData && gravidade(doc.estado.chave) >= 2)) continue;
      if (anterior && anterior.chave === chave && !mudouData) continue;

      const texto = msgs.avisoTransicao(doc, anterior ? { chave: anterior.estado, emoji: emojiDe(anterior.estado), titulo: tituloDe(anterior.estado) } : null, {
        agora: this.agora(),
      });
      const envio = await this.enviarParaTodos(texto, { tipo: 'aviso_transicao', referencia: `doc:${doc.id}` });
      if (envio.enviados) enviados.push({ documento_id: doc.id, chave });
    }

    // Persistir o retrato actual (inclui verdes, para detectar regressões futuras).
    const registos = [...r.red, ...r.orange, ...r.yellow, ...r.green].map((doc) => ({
      documento_id: doc.id,
      vencimento: doc.vencimento,
      estado: doc.estado.chave,
      chave: chaveAviso(doc),
      ultimo_aviso_em: enviados.some((e) => e.documento_id === doc.id) ? this.agora().toISOString() : undefined,
    }));
    await this.estado.gravarAvisos(registos);
    return enviados;
  }

  /** Processa a fila de pedidos imediatos (actualizações feitas no painel). */
  async processarPedidos(limite = 10) {
    const pedidos = await this.estado.pedidosPendentes(limite);
    const processados = [];
    for (const pedido of pedidos) {
      try {
        const mensagem = await this.mensagemDoPedido(pedido);
        if (mensagem) {
          await this.enviarParaTodos(mensagem, {
            tipo: pedido.tipo || 'documento_actualizado',
            referencia: pedido.referencia || (pedido.documento_id ? `doc:${pedido.documento_id}` : null),
          });
        }
        await this.estado.marcarPedidoProcessado(pedido.id, null);
        processados.push({ id: pedido.id, tipo: pedido.tipo, ok: true });
      } catch (e) {
        this.log.error?.(`Pedido ${pedido.id} falhou:`, e.message);
        await this.estado.marcarPedidoProcessado(pedido.id, e.message);
        processados.push({ id: pedido.id, tipo: pedido.tipo, ok: false, erro: e.message });
      }
    }
    return processados;
  }

  async documentoPorId(id) {
    const linhas = await this.sb.seleccionar(
      'documents',
      `select=id,tipo,num,ent,empresa_id,val,emi,per,valor,resp,loc,obs,anexo,companies(nome)&id=eq.${encodeURIComponent(id)}&limit=1`
    );
    if (!Array.isArray(linhas) || !linhas[0]) return null;
    const doc = normalizarDocumento(linhas[0]);
    doc.estado = classificar(doc.vencimento, doc.tipo, hojeISO(this.agora()));
    return doc;
  }

  async mensagemDoPedido(pedido) {
    const quando = this.agora();
    const tipo = String(pedido.tipo || 'documento_actualizado');

    if (tipo === 'resumo' || tipo === 'alerta') {
      const r = await this.resumoAtual();
      return msgs.alertaVencimentos(r, {
        agora: quando,
        linkPainel: this.config.envio.linkPainel,
        maxDetalhes: this.config.envio.maxDetalhes,
      });
    }
    if (tipo === 'actividade') {
      const eventos = pedido.dados && pedido.dados.eventos ? pedido.dados.eventos : [];
      return msgs.relatorioActividade(eventos, { agora: quando });
    }

    const doc = pedido.documento_id ? await this.documentoPorId(pedido.documento_id) : null;
    if (!doc) {
      this.log.warn?.(`Pedido ${pedido.id}: documento ${pedido.documento_id} não encontrado.`);
      return null;
    }
    const dados = pedido.dados || {};
    const autor = pedido.autor || dados.autor || '';

    if (tipo === 'documento_criado') {
      return msgs.relatorioCriacao(doc, { agora: quando, autor });
    }
    // documento_actualizado / documento_renovado
    return msgs.relatorioAtualizacao(
      [
        {
          empresa: doc.empresa,
          tipo: doc.tipo,
          num: doc.num,
          vencimentoAntigo: dados.vencimento_anterior || dados.vencimentoAntigo || null,
          vencimentoNovo: doc.vencimento,
          valorAnterior: dados.valor_anterior,
          valorNovo: doc.valor,
          nota: dados.nota || '',
          responsavel: doc.responsavel,
          anexo: dados.anexo || (doc.anexo ? String(doc.anexo).split('/').pop() : ''),
          estadoNovo: doc.estado,
        },
      ],
      { agora: quando, autor, origem: pedido.origem || 'painel MIP' }
    );
  }

  /**
   * Uma ronda completa.
   * @param {{forcarResumo?:boolean}} [opcoes]
   */
  async executarRonda(opcoes = {}) {
    const quando = this.agora();
    const resultado = { quando: quando.toISOString(), resumo: null, transicoes: [], pedidos: [], diarioEnviado: false };

    const r = await this.resumoAtual();
    resultado.resumo = { total: r.total, contagem: r.contagem };

    // 1. Fila de pedidos (relatórios imediatos do painel)
    resultado.pedidos = await this.processarPedidos(10);

    // 2. Resumo diário
    const ultimo = await this.ultimoEnvioDiario();
    const toca = opcoes.forcarResumo || deveEnviarDiario(ultimo, quando, this.config.horario.minHorasDiario, this.config.horario.horaAlerta);
    if (toca) {
      const envio = await this.enviarResumo({ resumo: r, tipo: opcoes.forcarResumo ? 'resumo_manual' : 'resumo_diario' });
      resultado.diarioEnviado = envio.enviados > 0;
    }

    // 3. Transições de estado
    resultado.transicoes = await this.avisosDeTransicao(r, { avisarNoPrimeiroCiclo: Boolean(opcoes.forcarResumo) });

    return resultado;
  }
}

function conn_log(log, texto, contagem) {
  const c = contagem || {};
  log.info?.(`${texto} — 🔴 ${c.red || 0} · 🟠 ${c.orange || 0} · 🟡 ${c.yellow || 0} · 🟢 ${c.green || 0}`);
}

function emojiDe(chave) {
  return { red: '🔴', orange: '🟠', yellow: '🟡', green: '🟢' }[chave] || '⚪';
}

function tituloDe(chave) {
  return { red: 'Expirado', orange: 'Crítico', yellow: 'Atenção', green: 'OK' }[chave] || '—';
}

module.exports = { Planificador, deveEnviarDiario, gravidade, emojiDe, tituloDe };
