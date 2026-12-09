'use strict';

/**
 * Construção das mensagens enviadas ao grupo de WhatsApp.
 * Texto simples + formatação nativa do WhatsApp (*negrito*, _itálico_, ```mono```).
 * Nada de HTML: o grupo recebe mensagens legíveis em qualquer telefone.
 */

const { classificar, hojeISO, horaLocal, chaveAviso } = require('./risco');

const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const MESES_LONGOS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

/** 2026-12-25 → "25 Dez 2026" */
function dataCurta(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '').trim());
  if (!m) return '—';
  const dia = Number(m[3]);
  const mes = MESES_CURTOS[Number(m[2]) - 1] || '—';
  return `${dia} ${mes} ${m[1]}`;
}

/** 2026-12-25 → "25 de Dezembro de 2026" */
function dataLonga(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '').trim());
  if (!m) return '—';
  return `${Number(m[3])} de ${MESES_LONGOS[Number(m[2]) - 1] || ''} de ${m[1]}`;
}

/** 35000 → "35 000,00 MZN" (o WhatsApp não gosta de espaços raros). */
function moeda(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n) || n === 0) return '0,00 MZN';
  return `${n.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u00a0\u202f]/g, ' ')} MZN`;
}

/** Frase de prazo: "venceu há 3 dias" / "vence em 12 dias" / "vence hoje". */
function prazo(dias) {
  if (dias === 0) return 'vence hoje';
  if (dias < 0) return `venceu há ${Math.abs(dias)} ${Math.abs(dias) === 1 ? 'dia' : 'dias'}`;
  return `vence em ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

function truncar(texto, max) {
  const s = String(texto || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Bloco de contagem no formato pedido:
 *
 *   🔴 Expirados / em atraso
 *   *0*
 */
function blocoContagem(emoji, rotulo, valor) {
  return `${emoji} ${rotulo}\n*${valor}*`;
}

/** Uma linha de documento para listas dentro de mensagens. */
function linhaDocumento(doc, opcoes = {}) {
  const maxEmpresa = opcoes.maxEmpresa || 32;
  const maxTipo = opcoes.maxTipo || 44;
  const partes = [`*${truncar(doc.empresa, maxEmpresa)}* · ${truncar(doc.tipo, maxTipo)}`];
  partes.push(`${doc.estado.emoji} ${prazo(doc.estado.dias)} (${dataCurta(doc.vencimento)})`);
  if (opcoes.mostrarValor && doc.valor > 0) partes.push(moeda(doc.valor));
  return `• ${partes.join(' — ')}`;
}

function assinatura(agora = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(hojeISO(agora));
  const dia = m ? `${Number(m[3])} ${MESES_CURTOS[Number(m[2]) - 1]} ${m[1]}` : hojeISO(agora);
  return `_MIP DOCUMENTOS · ${dia}, ${horaLocal(agora)}_`;
}

/**
 * Alerta diário de vencimentos enviado ao grupo.
 * @param {object} resumo resultado de risco.resumo()
 * @param {{agora?:Date, linkPainel?:string, maxDetalhes?:number, primeiroEnvio?:boolean}} [opcoes]
 */
function alertaVencimentos(resumo, opcoes = {}) {
  const agora = opcoes.agora || new Date();
  const maxDetalhes = opcoes.maxDetalhes || 8;
  const { contagem } = resumo;

  const linhas = [];
  linhas.push('🛡️ *MIP DOCUMENTOS — ALERTA DE VENCIMENTOS*');
  linhas.push(`_${dataLonga(resumo.hoje)}_`);
  linhas.push('');
  linhas.push('*Resumo da carteira*');
  linhas.push(blocoContagem('🔴', 'Expirados / em atraso', contagem.red));
  linhas.push('');
  linhas.push(blocoContagem('🟠', 'Críticos (≤15 dias)', contagem.orange));
  linhas.push('');
  linhas.push(blocoContagem('🟡', 'Atenção (≤30 dias)', contagem.yellow));
  linhas.push('');
  linhas.push(`🟢 Dentro do prazo\n*${contagem.green}*`);
  linhas.push('');
  linhas.push(`📄 Total de documentos monitorizados: *${resumo.total}*`);

  if (resumo.valorProximos30 > 0) {
    linhas.push(`💰 A pagar nos próximos 30 dias: *${moeda(resumo.valorProximos30)}*`);
  }

  // Os títulos das listas detalhadas não repetem os limites das cartas acima:
  // documentos de estrangeiros entram em "atenção" até 90 dias antes.
  const grupos = [
    { titulo: '🔴 *EXPIRADOS — acção imediata*', itens: resumo.red },
    { titulo: '🟠 *CRÍTICOS — vencem em breve*', itens: resumo.orange },
    { titulo: '🟡 *EM ATENÇÃO — a acompanhar*', itens: resumo.yellow },
  ];

  for (const grupo of grupos) {
    if (!grupo.itens.length) continue;
    linhas.push('');
    linhas.push(`${grupo.titulo} (${grupo.itens.length})`);
    for (const doc of grupo.itens.slice(0, maxDetalhes)) {
      linhas.push(linhaDocumento(doc, { mostrarValor: true }));
    }
    if (grupo.itens.length > maxDetalhes) {
      linhas.push(`_… e mais ${grupo.itens.length - maxDetalhes} documento(s)._`);
    }
  }

  if (!resumo.pendentes.length) {
    linhas.push('');
    linhas.push('✅ Nenhum documento expirado ou crítico. Situação controlada.');
  }

  linhas.push('');
  linhas.push('📲 Painel completo e anexos: aplicação MIP DOCUMENTOS');
  if (opcoes.linkPainel) linhas.push(opcoes.linkPainel);
  linhas.push(assinatura(agora));
  return linhas.join('\n');
}

/**
 * Relatório imediato de actualização de documento.
 * @param {object[]} mudancas lista de alterações
 * @param {{agora?:Date, autor?:string, origem?:string}} [opcoes]
 */
function relatorioAtualizacao(mudancas, opcoes = {}) {
  const agora = opcoes.agora || new Date();
  const lista = Array.isArray(mudancas) ? mudancas : [mudancas];
  const linhas = [];

  linhas.push('✅ *MIP DOCUMENTOS — DOCUMENTO ACTUALIZADO*');
  linhas.push(`_${dataLonga(hojeISO(agora))} · ${horaLocal(agora)}_`);
  linhas.push('');

  for (const m of lista) {
    const empresa = m.empresa || '—';
    const tipo = m.tipo || 'Documento';
    const estadoNovo = m.estadoNovo || classificar(m.vencimentoNovo, tipo, hojeISO(agora));
    const estadoAntigo = m.vencimentoAntigo ? classificar(m.vencimentoAntigo, tipo, hojeISO(agora)) : null;

    linhas.push(`📄 *${truncar(tipo, 60)}*`);
    linhas.push(`🏢 ${empresa}${m.num ? ` · ${m.num}` : ''}`);
    if (m.vencimentoAntigo || m.vencimentoNovo) {
      const de = m.vencimentoAntigo ? dataCurta(m.vencimentoAntigo) : '—';
      const para = m.vencimentoNovo ? dataCurta(m.vencimentoNovo) : '—';
      linhas.push(`🗓️ Vencimento: ${de} → *${para}*`);
    }
    if (m.valorAnterior !== undefined && m.valorNovo !== undefined && Number(m.valorAnterior) !== Number(m.valorNovo)) {
      linhas.push(`💰 Valor: ${moeda(m.valorAnterior)} → *${moeda(m.valorNovo)}*`);
    } else if (m.valorNovo !== undefined && m.valorNovo !== null) {
      linhas.push(`💰 Valor: ${moeda(m.valorNovo)}`);
    }
    linhas.push(`📊 Novo estado: ${estadoNovo.emoji} *${estadoNovo.titulo}* — ${prazo(estadoNovo.dias)}`);
    if (estadoAntigo && estadoAntigo.chave === 'red' && estadoNovo.chave !== 'red') {
      linhas.push('🎉 _Documento regularizado._');
    }
    if (m.nota) linhas.push(`📝 ${truncar(m.nota, 300)}`);
    if (m.responsavel) linhas.push(`👤 Responsável: ${m.responsavel}`);
    if (m.anexo) linhas.push(`📎 Comprovativo anexado: ${truncar(m.anexo, 80)}`);
    linhas.push('');
  }

  if (opcoes.autor) linhas.push(`👥 Registado por: *${opcoes.autor}*${opcoes.origem ? ` (${opcoes.origem})` : ''}`);
  linhas.push(assinatura(agora));
  return linhas.join('\n');
}

/** Relatório de criação de um documento novo. */
function relatorioCriacao(doc, opcoes = {}) {
  const agora = opcoes.agora || new Date();
  const estado = doc.estado || classificar(doc.vencimento, doc.tipo, hojeISO(agora));
  const linhas = [
    '🆕 *MIP DOCUMENTOS — NOVO DOCUMENTO REGISTADO*',
    `_${dataLonga(hojeISO(agora))} · ${horaLocal(agora)}_`,
    '',
    `📄 *${truncar(doc.tipo, 60)}*`,
    `🏢 ${doc.empresa || '—'}${doc.num ? ` · ${doc.num}` : ''}`,
  ];
  if (doc.ent) linhas.push(`🏛️ Entidade: ${truncar(doc.ent, 60)}`);
  linhas.push(`🗓️ Vencimento: *${dataCurta(doc.vencimento)}* (${prazo(estado.dias)})`);
  linhas.push(`📊 Estado: ${estado.emoji} *${estado.titulo}*`);
  if (doc.valor > 0) linhas.push(`💰 Valor: ${moeda(doc.valor)}`);
  if (doc.responsavel) linhas.push(`👤 Responsável: ${doc.responsavel}`);
  if (doc.anexo) linhas.push(`📎 Anexo: ${truncar(doc.anexo, 80)}`);
  if (opcoes.autor) linhas.push(`\n👥 Registado por: *${opcoes.autor}*`);
  linhas.push(assinatura(agora));
  return linhas.join('\n');
}

/** Relatório de actividade (várias acções em bloco). */
function relatorioActividade(eventos, opcoes = {}) {
  const agora = opcoes.agora || new Date();
  const linhas = ['📋 *MIP DOCUMENTOS — ACTIVIDADE RECENTE*', `_${dataLonga(hojeISO(agora))} · ${horaLocal(agora)}_`, ''];
  for (const ev of eventos || []) {
    linhas.push(`• *${ev.quem || 'Sistema'}* — ${ev.acao || 'Actualização'}${ev.detalhe ? `: ${truncar(ev.detalhe, 160)}` : ''}`);
  }
  linhas.push('');
  linhas.push(assinatura(agora));
  return linhas.join('\n');
}

/** Mensagem de boas-vindas quando o bot entra/fica activo num grupo. */
function boasVindas(nomeGrupo, opcoes = {}) {
  const agora = opcoes.agora || new Date();
  return [
    '🛡️ *MIP DOCUMENTOS ligado a este grupo*',
    `_${nomeGrupo ? `${nomeGrupo} · ` : ''}${dataLonga(hojeISO(agora))}_`,
    '',
    'A partir de agora envio aqui:',
    '• resumo diário dos documentos por expirar (🔴 / 🟠 / 🟡);',
    '• relatório imediato sempre que um documento for actualizado ou renovado;',
    '• aviso assim que um documento expira ou entra em estado crítico.',
    '',
    'Comandos disponíveis (gestores):',
    '• *!mip estado* — resumo agora',
    '• *!mip enviar* — envio imediato do resumo',
    '• *!mip grupo* — identificar este grupo',
    '• *!mip ajuda* — esta mensagem',
    '',
    assinatura(agora),
  ].join('\n');
}

/** Aviso de transição de estado (ex.: passou a expirado). */
function avisoTransicao(doc, estadoAnterior, opcoes = {}) {
  const agora = opcoes.agora || new Date();
  const estado = doc.estado || classificar(doc.vencimento, doc.tipo, hojeISO(agora));
  const linhas = [
    `${estado.emoji} *MIP DOCUMENTOS — ${estado.titulo.toUpperCase()}*`,
    `_${dataLonga(hojeISO(agora))} · ${horaLocal(agora)}_`,
    '',
    `📄 *${truncar(doc.tipo, 60)}*`,
    `🏢 ${doc.empresa || '—'}${doc.num ? ` · ${doc.num}` : ''}`,
    `🗓️ Vencimento: *${dataCurta(doc.vencimento)}* (${prazo(estado.dias)})`,
  ];
  if (estadoAnterior && estadoAnterior.chave !== estado.chave) {
    linhas.push(`🔄 Estado: ${estadoAnterior.emoji} ${estadoAnterior.titulo} → ${estado.emoji} *${estado.titulo}*`);
  }
  if (doc.responsavel) linhas.push(`👤 Responsável: ${doc.responsavel}`);
  if (doc.valor > 0) linhas.push(`💰 Valor: ${moeda(doc.valor)}`);
  linhas.push('');
  linhas.push(estado.chave === 'red' ? '⚠️ *Acção imediata necessária.*' : '⚠️ *Renove antes do vencimento.*');
  linhas.push(assinatura(agora));
  return linhas.join('\n');
}

/** Texto de ajuda dos comandos. */
function ajuda() {
  return [
    '*MIP DOCUMENTOS — comandos do bot*',
    '',
    '• *!mip estado* — resumo do estado dos documentos',
    '• *!mip enviar* — enviar agora o resumo ao grupo',
    '• *!mip pendentes* — lista detalhada dos documentos pendentes',
    '• *!mip grupo* — mostrar o identificador deste grupo',
    '• *!mip silenciar* — desligar avisos automáticos neste servidor',
    '• *!mip ativar* — religar avisos automáticos',
    '• *!mip ajuda* — esta mensagem',
    '',
    'Os comandos só são aceites de gestores (WHATSAPP_ADMIN_NUMEROS) ou do próprio grupo configurado.',
  ].join('\n');
}

/** Lista detalhada de pendentes (comando !mip pendentes). */
function listaPendentes(resumo, opcoes = {}) {
  const agora = opcoes.agora || new Date();
  const linhas = ['📋 *MIP DOCUMENTOS — PENDENTES*', `_${dataLonga(resumo.hoje)} · ${horaLocal(agora)}_`, ''];
  if (!resumo.pendentes.length) {
    linhas.push('✅ Nenhum documento pendente.');
  } else {
    const blocos = [
      ['🔴 Expirados / em atraso', resumo.red],
      ['🟠 Críticos (≤15 dias)', resumo.orange],
      ['🟡 Atenção (≤30 dias)', resumo.yellow],
    ];
    for (const [titulo, itens] of blocos) {
      if (!itens.length) continue;
      linhas.push(`${titulo} — *${itens.length}*`);
      for (const doc of itens.slice(0, 25)) linhas.push(linhaDocumento(doc, { mostrarValor: true }));
      if (itens.length > 25) linhas.push(`_… e mais ${itens.length - 25}._`);
      linhas.push('');
    }
  }
  linhas.push(assinatura(agora));
  return linhas.join('\n');
}

module.exports = {
  dataCurta,
  dataLonga,
  moeda,
  prazo,
  assinatura,
  alertaVencimentos,
  relatorioAtualizacao,
  relatorioCriacao,
  relatorioActividade,
  boasVindas,
  avisoTransicao,
  ajuda,
  listaPendentes,
  chaveAviso,
};
