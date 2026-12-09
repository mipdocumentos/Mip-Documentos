'use strict';

/**
 * Pré-visualização das mensagens no terminal — sem WhatsApp e sem Supabase.
 *
 *   node automation/whatsapp/scripts/preview.js
 *   node automation/whatsapp/scripts/preview.js --dados exemplos.json
 */

const { resumo } = require('../src/risco');
const msgs = require('../src/mensagens');

const EXEMPLOS = [
  { id: 1, tipo: 'Taxa de Letreiro', num: 'TAE-2026/014', empresa_id: 1, empresa: 'Padaria Casa do Pão', val: '2026-11-30', valor: 4500, resp: 'Amélia Sitoe', anexo: 'doc_1_alvara.pdf' },
  { id: 2, tipo: 'Declaração de IVA', num: 'IVA-11/2026', empresa_id: 2, empresa: 'Comercial Nampula, Lda.', val: '2026-12-15', valor: 38500, resp: 'Contabilidade' },
  { id: 3, tipo: 'Contrato de Mão de Obra Estrangeira', num: 'CMOE-07/2026', empresa_id: 2, empresa: 'Comercial Nampula, Lda.', val: '2027-01-20', valor: 12000, resp: 'RH' },
  { id: 4, tipo: 'INSS Mensal', num: 'INSS-11/2026', empresa_id: 3, empresa: 'Transportes Namialo', val: '2026-12-22', valor: 15600 },
  { id: 5, tipo: 'Alvará / Licença de Funcionamento', num: 'ALV-2025/09', empresa_id: 1, empresa: 'Padaria Casa do Pão', val: '2027-06-30', valor: 0 },
];

const hoje = process.env.PREVIEW_HOJE || '2026-12-09';
const r = resumo(EXEMPLOS, { hoje });

const separador = '─'.repeat(64);
process.stdout.write(`${separador}\n1) ALERTA DIÁRIO DE VENCIMENTOS\n${separador}\n`);
process.stdout.write(`${msgs.alertaVencimentos(r, { agora: new Date(`${hoje}T08:00:00Z`), linkPainel: 'https://mip-documentos.vercel.app' })}\n`);

process.stdout.write(`\n${separador}\n2) RELATÓRIO DE ACTUALIZAÇÃO (renovação)\n${separador}\n`);
process.stdout.write(
  `${msgs.relatorioAtualizacao(
    [
      {
        empresa: 'Padaria Casa do Pão',
        tipo: 'Taxa de Letreiro',
        num: 'TAE-2026/014',
        vencimentoAntigo: '2026-11-30',
        vencimentoNovo: '2027-11-30',
        valorAnterior: 4500,
        valorNovo: 4800,
        nota: 'Pagamento da taxa municipal 2027 — comprovativo nº 4421.',
        responsavel: 'Amélia Sitoe',
        anexo: 'comprovativo_4421.pdf',
      },
    ],
    { agora: new Date(`${hoje}T10:12:00Z`), autor: 'Amélia Sitoe', origem: 'painel MIP' }
  )}\n`
);

process.stdout.write(`\n${separador}\n3) NOVO DOCUMENTO\n${separador}\n`);
process.stdout.write(
  `${msgs.relatorioCriacao(
    {
      empresa: 'Transportes Namialo',
      tipo: 'Visto do Trabalhador (Estrangeiro)',
      num: 'VST-2026/31',
      ent: 'Direcção Nacional de Migração',
      vencimento: '2027-01-05',
      valor: 7200,
      responsavel: 'RH',
      anexo: 'visto_31.pdf',
    },
    { agora: new Date(`${hoje}T11:40:00Z`), autor: 'Gestor MIP' }
  )}\n`
);

process.stdout.write(`\n${separador}\n4) COMANDO !mip pendentes\n${separador}\n`);
process.stdout.write(`${msgs.listaPendentes(r, { agora: new Date(`${hoje}T12:00:00Z`) })}\n`);
