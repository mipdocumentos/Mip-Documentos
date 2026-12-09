'use strict';

/**
 * Logger mínimo com níveis — evita dependências extra no processo do bot.
 */

const NIVEIS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

function criarLogger(nivel = 'info') {
  const minimo = NIVEIS[nivel] === undefined ? NIVEIS.info : NIVEIS[nivel];
  const escrever = (n, args) => {
    if (NIVEIS[n] < minimo) return;
    const carimbo = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const prefixo = `[${carimbo}] ${n.toUpperCase().padEnd(5)}`;
    // eslint-disable-next-line no-console
    (n === 'error' ? console.error : n === 'warn' ? console.warn : console.log)(prefixo, ...args);
  };
  return {
    nivel,
    debug: (...a) => escrever('debug', a),
    info: (...a) => escrever('info', a),
    warn: (...a) => escrever('warn', a),
    error: (...a) => escrever('error', a),
    child: () => criarLogger(nivel),
  };
}

module.exports = { criarLogger, NIVEIS };
