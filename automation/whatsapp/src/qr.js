'use strict';

/**
 * Geração do QR code para o painel.
 *
 * A Baileys devolve o conteúdo do QR como texto (não como imagem). O painel
 * precisa de uma imagem, por isso usamos o pacote `qrcode` (opcional):
 * se não estiver instalado, devolvemos o texto e o painel mostra as instruções
 * alternativas (terminal com `npm run qr`, ou emparelhamento por número).
 */

let qrcode = null;
try {
  // Dependência opcional — não impede o bot de arrancar.
  // eslint-disable-next-line global-require
  qrcode = require('qrcode');
} catch {
  qrcode = null;
}

function disponivel() {
  return Boolean(qrcode && typeof qrcode.toDataURL === 'function');
}

/**
 * @param {string} conteudo texto do QR devolvido pela Baileys
 * @returns {Promise<{dataUrl:string|null, texto:string, suportado:boolean}>}
 */
async function paraImagem(conteudo) {
  const texto = String(conteudo || '');
  if (!texto) return { dataUrl: null, texto: '', suportado: disponivel() };
  if (texto.startsWith('data:')) return { dataUrl: texto, texto, suportado: true };
  if (!disponivel()) return { dataUrl: null, texto, suportado: false };
  const dataUrl = await qrcode.toDataURL(texto, {
    margin: 1,
    width: 320,
    errorCorrectionLevel: 'M',
    color: { dark: '#0a4a37', light: '#ffffff' },
  });
  return { dataUrl, texto, suportado: true };
}

module.exports = { paraImagem, disponivel };
