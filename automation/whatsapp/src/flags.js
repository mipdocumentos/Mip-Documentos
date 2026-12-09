'use strict';

/**
 * Pequeno ficheiro JSON de estado local (ex.: silenciar avisos).
 * Guarda-se em automation/whatsapp/dados/flags.json (ignorado pelo Git).
 */

const fs = require('node:fs');
const path = require('node:path');

class Flags {
  constructor(directorio, inicial = {}) {
    this.ficheiro = path.join(directorio, 'flags.json');
    this.dados = { silenciado: false, ...inicial };
    try {
      fs.mkdirSync(directorio, { recursive: true });
      if (fs.existsSync(this.ficheiro)) {
        Object.assign(this.dados, JSON.parse(fs.readFileSync(this.ficheiro, 'utf8')));
      }
    } catch {
      /* primeira execução: fica com os valores por omissão */
    }
  }

  ler() {
    return { ...this.dados };
  }

  obter(nome, porOmissao = false) {
    return this.dados[nome] === undefined ? porOmissao : this.dados[nome];
  }

  definir(nome, valor) {
    this.dados[nome] = valor;
    try {
      fs.writeFileSync(this.ficheiro, JSON.stringify(this.dados, null, 2));
    } catch {
      /* sem permissões de escrita: mantém só em memória */
    }
    return valor;
  }
}

/** Versão em memória (testes). */
class FlagsMemoria {
  constructor(inicial = {}) {
    this.dados = { silenciado: false, ...inicial };
  }
  ler() {
    return { ...this.dados };
  }
  obter(nome, porOmissao = false) {
    return this.dados[nome] === undefined ? porOmissao : this.dados[nome];
  }
  definir(nome, valor) {
    this.dados[nome] = valor;
    return valor;
  }
}

module.exports = { Flags, FlagsMemoria };
