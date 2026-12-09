'use strict';

/**
 * Modo demonstração — arranca o painel do bot sem Supabase e sem WhatsApp.
 *
 *   node automation/whatsapp/src/index.js --demo
 *
 * Útil para ver as mensagens e o painel antes de configurar credenciais.
 * Nada é enviado para fora: os "envios" ficam em memória e no log.
 */

const { EstadoMemoria } = require('./estado');

const HOJE = () => new Date();

function isoRelativo(dias) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

function documentosDemo() {
  const base = [
    { id: 1, tipo: 'Taxa de Letreiro', num: 'TAE-2026/014', empresa: 'Padaria Casa do Pão', dias: -9, valor: 4500, resp: 'Amélia Sitoe', anexo: 'doc_1_alvara.pdf' },
    { id: 2, tipo: 'Declaração de IVA', num: 'IVA-11/2026', empresa: 'Comercial Nampula, Lda.', dias: -2, valor: 38500, resp: 'Contabilidade' },
    { id: 3, tipo: 'INSS Mensal', num: 'INSS-11/2026', empresa: 'Transportes Namialo', dias: 4, valor: 15600, resp: 'RH' },
    { id: 4, tipo: 'Contrato de Mão de Obra Estrangeira', num: 'CMOE-07/2026', empresa: 'Comercial Nampula, Lda.', dias: 12, valor: 12000, resp: 'RH' },
    { id: 5, tipo: 'Cartão de Saúde (Trabalhador)', num: 'CS-14', empresa: 'Transportes Namialo', dias: 21, valor: 1200, resp: 'RH' },
    { id: 6, tipo: 'Alvará / Licença de Funcionamento', num: 'ALV-2025/09', empresa: 'Padaria Casa do Pão', dias: 65, valor: 0, resp: 'Gerência' },
    { id: 7, tipo: 'NUIT', num: 'NUIT-001', empresa: 'Padaria Casa do Pão', dias: 240, valor: 0, resp: 'Gerência' },
    { id: 8, tipo: 'Visto do Trabalhador (Estrangeiro)', num: 'VST-2026/31', empresa: 'Transportes Namialo', dias: 75, valor: 7200, resp: 'RH' },
  ];
  return base.map((d) => ({
    id: d.id,
    tipo: d.tipo,
    num: d.num,
    ent: 'Entidade emissora',
    empresa_id: 1,
    val: isoRelativo(d.dias),
    valor: d.valor,
    resp: d.resp,
    anexo: d.anexo || null,
    companies: { nome: d.empresa },
  }));
}

function criarSupabaseDemo() {
  return {
    documentos: async () => documentosDemo(),
    seleccionar: async () => [],
    inserir: async () => [],
    upsert: async () => [],
    actualizar: async () => [],
    apagar: async () => [],
  };
}

function criarCanalDemo(logger = console) {
  return {
    pronto: true,
    utilizador: 'demo',
    ultimoQr: null,
    envios: [],
    jid() {
      return '120363000000000000@g.us';
    },
    definirGrupo(jid) {
      this.grupo = jid;
    },
    async enviar(jid, texto) {
      this.envios.push({ jid, texto, em: new Date().toISOString() });
      logger.info?.(`[DEMO] Mensagem para ${jid}:\n${texto}\n`);
    },
    async listarGrupos() {
      return [
        { jid: '120363000000000000@g.us', nome: 'MIP — Documentos (demo)', participantes: 14 },
        { jid: '120363111111111111@g.us', nome: 'MIP — Direcção', participantes: 5 },
      ];
    },
    async desligar() {},
    estadoSessao() {
      return { existe: true, credenciais: true, numero: '258841234567', ficheiros: 12, bytes: 2048, actualizada: new Date().toISOString(), pronto: true };
    },
    async pedirCodigoPareamento(numero) {
      return { numero: String(numero).replace(/[^\d]/g, ''), codigo: 'ABCD-1234' };
    },
    async terminarSessao() {
      return 0;
    },
  };
}

module.exports = { documentosDemo, criarSupabaseDemo, criarCanalDemo, EstadoMemoria, HOJE, isoRelativo };
