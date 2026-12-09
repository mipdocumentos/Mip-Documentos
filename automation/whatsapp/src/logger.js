'use strict';

/**
 * Logger do bot — consola + ficheiro diário.
 *
 * No Windows Server o bot corre como Serviço: não há consola visível, por isso
 * os logs vão também para `logs/bot-AAAA-MM-DD.log` (ficheiro por dia, rotação
 * automática). Sem dependências externas.
 *
 * Configuração: LOG_NIVEL (debug|info|warn|error|silent) e WHATSAPP_DIR_LOGS.
 */

const fs = require('node:fs');
const path = require('node:path');

const NIVEIS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

function dataLocal(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function carimbo(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${dataLocal(d)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Escritor de ficheiro com uma linha por evento. Falha em silêncio se não puder escrever. */
function criarEscritorFicheiro(directorio, maxDias = 14) {
  let diaActual = null;
  let ficheiro = null;
  let erroReportado = false;

  function garantir(dia) {
    if (diaActual === dia) return ficheiro;
    diaActual = dia;
    try {
      fs.mkdirSync(directorio, { recursive: true });
      // Rotação: apaga logs mais antigos que `maxDias`.
      const limite = Date.now() - maxDias * 86400000;
      for (const nome of fs.readdirSync(directorio)) {
        if (!/^bot-\d{4}-\d{2}-\d{2}\.log$/.test(nome)) continue;
        const p = path.join(directorio, nome);
        try {
          if (fs.statSync(p).mtimeMs < limite) fs.unlinkSync(p);
        } catch {
          /* ignora */
        }
      }
      ficheiro = path.join(directorio, `bot-${dia}.log`);
    } catch {
      ficheiro = null;
    }
    return ficheiro;
  }

  return function escrever(linha) {
    const f = garantir(dataLocal());
    if (!f) return;
    try {
      fs.appendFileSync(f, `${linha}\n`, 'utf8');
    } catch (e) {
      if (!erroReportado) {
        erroReportado = true;
        // eslint-disable-next-line no-console
        console.error('Aviso: não foi possível escrever o log em disco:', e.message);
      }
    }
  };
}

function formatar(args) {
  return args
    .map((a) => {
      if (a instanceof Error) return a.stack || a.message;
      if (typeof a === 'string') return a;
      try {
        return JSON.stringify(a);
      } catch {
        return String(a);
      }
    })
    .join(' ');
}

function criarLogger(nivel = 'info', opcoes = {}) {
  const minimo = NIVEIS[nivel] === undefined ? NIVEIS.info : NIVEIS[nivel];
  const paraFicheiro = opcoes.semFicheiro ? null : criarEscritorFicheiro(opcoes.directorio || path.join(__dirname, '..', 'logs'), opcoes.maxDias || 14);
  const espelhar = opcoes.consola !== false;

  const escrever = (n, args) => {
    if (NIVEIS[n] < minimo) return;
    const linha = `[${carimbo()}] ${n.toUpperCase().padEnd(5)} ${formatar(args)}`;
    if (espelhar) {
      const destino = n === 'error' ? console.error : n === 'warn' ? console.warn : console.log;
      destino(linha);
    }
    if (paraFicheiro) paraFicheiro(linha);
  };

  return {
    nivel,
    debug: (...a) => escrever('debug', a),
    info: (...a) => escrever('info', a),
    warn: (...a) => escrever('warn', a),
    error: (...a) => escrever('error', a),
    child: () => criarLogger(nivel, opcoes),
  };
}

module.exports = { criarLogger, criarEscritorFicheiro, NIVEIS, dataLocal };
