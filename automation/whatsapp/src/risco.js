'use strict';

/**
 * Motor de risco dos documentos — espelha exactamente a regra usada no browser
 * (js/app.js → estado()), para que o alerta do WhatsApp e a aplicação nunca
 * discordem sobre o estado de um documento.
 *
 *   🔴 red     — vencimento no passado
 *   🟠 orange  — faltam <= 15 dias (<= 30 dias para documentos de estrangeiros)
 *   🟡 yellow  — faltam <= 30 dias (<= 90 dias para documentos de estrangeiros)
 *   🟢 green   — dentro do prazo
 *   🟡 yellow  — sem data válida ("Sem data")
 *
 * Sem dependências externas: pode ser usado no bot, na Edge Function e nos testes.
 */

const FUSO = 'Africa/Maputo';
const DIA_MS = 86400000;

/** Tipos que seguem o regime alargado (90 dias de antecedência). */
const REGEX_ESTRANGEIRO = /Estrangeir|Visto|Autoriza[çc][ãa]o de Trabalho|M[ãa]o de Obra/i;

/** Limites (em dias) para cada regime. */
const LIMITES = { normal: { critico: 15, atencao: 30 }, estrangeiro: { critico: 30, atencao: 90 } };

const ESTADOS = {
  red: { chave: 'red', emoji: '🔴', titulo: 'Expirado' },
  orange: { chave: 'orange', emoji: '🟠', titulo: 'Crítico' },
  yellow: { chave: 'yellow', emoji: '🟡', titulo: 'Atenção' },
  green: { chave: 'green', emoji: '🟢', titulo: 'OK' },
};

/** Data (YYYY-MM-DD) de hoje no fuso de Maputo. */
function hojeISO(agora = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora);
}

/** Hora local de Maputo, ex.: "09:30". */
function horaLocal(agora = new Date()) {
  return new Intl.DateTimeFormat('pt-PT', {
    timeZone: FUSO,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(agora);
}

/** Converte "YYYY-MM-DD" em milissegundos UTC (meia-noite), ou null. */
function msData(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? ms : null;
}

function diasAte(vencimento, referenciaISO) {
  const a = msData(vencimento);
  const b = msData(referenciaISO);
  if (a === null || b === null) return null;
  return Math.round((a - b) / DIA_MS);
}

function ehEstrangeiro(tipo) {
  return REGEX_ESTRANGEIRO.test(String(tipo || ''));
}

function limites(tipo) {
  return ehEstrangeiro(tipo) ? LIMITES.estrangeiro : LIMITES.normal;
}

/**
 * Classifica um vencimento.
 * @param {string} vencimento data "YYYY-MM-DD"
 * @param {string} tipo       tipo de documento
 * @param {string} [referenciaISO] data de referência (por omissão: hoje em Maputo)
 * @returns {{chave:string,emoji:string,titulo:string,dias:number}}
 */
function classificar(vencimento, tipo, referenciaISO = hojeISO()) {
  const dias = diasAte(vencimento, referenciaISO);
  if (dias === null) return { chave: 'yellow', emoji: '🟡', titulo: 'Sem data', dias: 0 };
  const { critico, atencao } = limites(tipo);
  if (dias < 0) return { chave: 'red', emoji: '🔴', titulo: 'Expirado', dias };
  if (dias <= critico) return { chave: 'orange', emoji: '🟠', titulo: 'Crítico', dias };
  if (dias <= atencao) return { chave: 'yellow', emoji: '🟡', titulo: 'Atenção', dias };
  return { chave: 'green', emoji: '🟢', titulo: 'OK', dias };
}

/** Normaliza uma linha de `documents` (join com `companies`) para o relatório. */
function normalizarDocumento(linha) {
  const empresa = linha.empresa || linha.companies || null;
  return {
    id: linha.id,
    tipo: linha.tipo || 'Documento',
    num: linha.num || '',
    ent: linha.ent || '',
    empresa_id: linha.empresa_id,
    empresa: (empresa && empresa.nome) || linha.empresa_nome || linha.empresa || '—',
    vencimento: linha.val || linha.vencimento || null,
    emi: linha.emi || null,
    periodicidade: linha.per || linha.periodicidade || '',
    valor: Number(linha.valor || 0),
    responsavel: linha.resp || linha.responsavel || '',
    local: linha.loc || linha.local || '',
    observacoes: linha.obs || linha.observacoes || '',
    anexo: linha.anexo || null,
  };
}

/**
 * Calcula o resumo de risco de uma lista de documentos.
 * @param {object[]} documentos linhas de `documents` (com `companies` ou `empresa`)
 * @param {{hoje?:string, empresa?:boolean}} [opcoes]
 */
function resumo(documentos, opcoes = {}) {
  const hoje = opcoes.hoje || hojeISO();
  const docs = (documentos || []).map(normalizarDocumento);
  const contagem = { red: 0, orange: 0, yellow: 0, green: 0 };
  const detalhados = docs.map((d) => ({ ...d, estado: classificar(d.vencimento, d.tipo, hoje) }));

  for (const d of detalhados) contagem[d.estado.chave] += 1;

  const porPrazo = (a, b) => {
    const da = a.estado.dias;
    const db = b.estado.dias;
    if (da !== db) return da - db;
    return String(a.empresa).localeCompare(String(b.empresa), 'pt');
  };

  const red = detalhados.filter((d) => d.estado.chave === 'red').sort(porPrazo);
  const orange = detalhados.filter((d) => d.estado.chave === 'orange').sort(porPrazo);
  const yellow = detalhados.filter((d) => d.estado.chave === 'yellow').sort(porPrazo);
  const green = detalhados.filter((d) => d.estado.chave === 'green').sort(porPrazo);

  const valorProximos30 = detalhados
    .filter((d) => d.estado.dias >= 0 && d.estado.dias <= 30 && d.valor > 0)
    .reduce((soma, d) => soma + d.valor, 0);

  const porEmpresa = new Map();
  for (const d of detalhados) {
    if (!porEmpresa.has(d.empresa)) porEmpresa.set(d.empresa, { empresa: d.empresa, red: 0, orange: 0, yellow: 0, green: 0 });
    porEmpresa.get(d.empresa)[d.estado.chave] += 1;
  }

  return {
    hoje,
    total: detalhados.length,
    contagem,
    red,
    orange,
    yellow,
    green,
    pendentes: [...red, ...orange, ...yellow],
    valorProximos30,
    porEmpresa: [...porEmpresa.values()].sort((a, b) => b.red - a.red || b.orange - a.orange || a.empresa.localeCompare(b.empresa, 'pt')),
  };
}

/**
 * Chave estável de um aviso de transição: identifica o documento, o vencimento
 * e o estado. Mudar de vencimento (renovação) ou agravar o estado gera aviso novo.
 */
function chaveAviso(doc) {
  return `${doc.id}:${doc.vencimento || 'sem-data'}:${doc.estado.chave}`;
}

module.exports = {
  FUSO,
  ESTADOS,
  LIMITES,
  hojeISO,
  horaLocal,
  msData,
  diasAte,
  ehEstrangeiro,
  limites,
  classificar,
  normalizarDocumento,
  resumo,
  chaveAviso,
};
