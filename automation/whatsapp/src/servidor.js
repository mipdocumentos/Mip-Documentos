'use strict';

/**
 * Servidor HTTP de operação do bot (painel de controlo e verificação de saúde).
 *
 *   GET  /            → página HTML de controlo (QR code, estado, grupos)
 *   GET  /health      → { ok, pronto, canal, grupo, ultimoEnvio }
 *   GET  /api/estado  → resumo de risco actual + estado da ligação
 *   POST /api/enviar  → força o envio do resumo ao grupo
 *   GET  /api/grupos  → grupos em que o número está (Baileys)
 *   GET  /api/qr      → QR code actual (texto/dataURL) para ligar o telemóvel
 *
 * Se WHATSAPP_PAINEL_TOKEN estiver definido, /api/* exige
 * `Authorization: Bearer <token>` (a página / pede o token).
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

function json(res, status, corpo) {
  const texto = JSON.stringify(corpo);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(texto);
}

function lerCorpo(req, limite = 1024 * 64) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const partes = [];
    req.on('data', (c) => {
      total += c.length;
      if (total > limite) {
        reject(new Error('Corpo do pedido demasiado grande.'));
        req.destroy();
        return;
      }
      partes.push(c);
    });
    req.on('end', () => {
      const bruto = Buffer.concat(partes).toString('utf8');
      if (!bruto) return resolve({});
      try {
        resolve(JSON.parse(bruto));
      } catch {
        reject(new Error('JSON inválido.'));
      }
    });
    req.on('error', reject);
  });
}

function criarServidor({ bot, config, logger = console }) {
  const token = config.servidor.token;

  const autenticado = (req) => {
    if (!token) return true;
    const cabecalho = req.headers.authorization || '';
    return cabecalho === `Bearer ${token}`;
  };

  const pagina = fs.readFileSync(path.join(__dirname, '..', 'publico', 'index.html'), 'utf8');

  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const rota = url.pathname.replace(/\/+$/, '') || '/';

    try {
      if (req.method === 'GET' && (rota === '/' || rota === '/index.html')) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'SAMEORIGIN',
        });
        res.end(pagina);
        return;
      }

      if (req.method === 'GET' && rota === '/health') {
        json(res, 200, {
          ok: true,
          pronto: Boolean(bot.pronto()),
          canal: config.canal,
          grupo: bot.grupoJid() || null,
          sessao: bot.estadoSessao ? bot.estadoSessao() : null,
        });
        return;
      }

      if (!autenticado(req)) {
        json(res, 401, { ok: false, erro: 'Token do painel inválido ou em falta.' });
        return;
      }

      if (req.method === 'GET' && rota === '/api/estado') {
        const r = await bot.resumoAtual();
        json(res, 200, {
          ok: true,
          pronto: Boolean(bot.pronto()),
          canal: config.canal,
          grupo: bot.grupoJid() || null,
          hoje: r.hoje,
          total: r.total,
          contagem: r.contagem,
          valorProximos30: r.valorProximos30,
          pendentes: r.pendentes.slice(0, 60).map((d) => ({
            id: d.id,
            empresa: d.empresa,
            tipo: d.tipo,
            num: d.num,
            vencimento: d.vencimento,
            estado: d.estado,
          })),
          empresas: r.porEmpresa,
          ultimoEnvio: bot.ultimoEnvio(),
        });
        return;
      }

      if (req.method === 'POST' && rota === '/api/enviar') {
        const envio = await bot.enviarResumoAgora();
        json(res, 200, { ok: envio.enviados > 0, enviados: envio.enviados, destinos: envio.destinos });
        return;
      }

      if (req.method === 'POST' && rota === '/api/ronda') {
        const resultado = await bot.ronda({ forcarResumo: false });
        json(res, 200, { ok: true, resultado });
        return;
      }

      if (req.method === 'GET' && rota === '/api/grupos') {
        const grupos = await bot.listarGrupos();
        json(res, 200, { ok: true, grupos });
        return;
      }

      if (req.method === 'POST' && rota === '/api/grupo') {
        const corpo = await lerCorpo(req);
        const jid = await bot.definirGrupo(corpo.jid || corpo.convite || '');
        json(res, 200, { ok: true, jid });
        return;
      }

      if (req.method === 'GET' && rota === '/api/qr') {
        json(res, 200, { ok: true, qr: bot.qrAtual(), pronto: Boolean(bot.pronto()) });
        return;
      }

      json(res, 404, { ok: false, erro: 'Rota não encontrada.' });
    } catch (e) {
      logger.error?.('Erro no servidor do bot:', e.message);
      json(res, 500, { ok: false, erro: e.message });
    }
  });

  return servidor;
}

module.exports = { criarServidor };
