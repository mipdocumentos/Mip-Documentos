'use strict';

/**
 * Gestão da sessão do WhatsApp guardada em disco (credenciais do dispositivo).
 *
 * A sessão é escrita pela Baileys com `useMultiFileAuthState`:
 *   sessao/creds.json                     credenciais principais
 *   sessao/app-state-sync-key-*.json      chaves de sincronização
 *   sessao/pre-key-*.json, sessao/session-*.json
 *
 * Aqui só se inspecciona e se apaga — nunca se alteram os ficheiros à mão.
 * O diretório está no .gitignore e nunca deve ser versionado nem copiado para
 * outro servidor sem necessidade absoluta (é equivalente à password do número).
 */

const fs = require('node:fs');
const path = require('node:path');

const FICHEIRO_CREDENCIAIS = 'creds.json';

function credenciais(dir) {
  return path.join(dir, FICHEIRO_CREDENCIAIS);
}

/** A sessão existe e tem credenciais válidas? */
function temCredenciais(dir) {
  try {
    const bruto = fs.readFileSync(credenciais(dir), 'utf8');
    const json = JSON.parse(bruto);
    return Boolean(json && json.me);
  } catch {
    return false;
  }
}

/** Número associado à sessão (ex.: "258841234567"), ou null. */
function numeroDaSessao(dir) {
  try {
    const json = JSON.parse(fs.readFileSync(credenciais(dir), 'utf8'));
    const id = json && json.me && json.me.id ? String(json.me.id) : '';
    return id ? id.split(':')[0] : null;
  } catch {
    return null;
  }
}

/** Resumo para o painel/`/health`. */
function estadoSessao(dir) {
  const existe = fs.existsSync(dir);
  if (!existe) {
    return { existe: false, credenciais: false, numero: null, ficheiros: 0, bytes: 0, criada: null, actualizada: null };
  }
  let ficheiros = 0;
  let bytes = 0;
  let criada = null;
  let actualizada = null;
  try {
    for (const nome of fs.readdirSync(dir)) {
      const p = path.join(dir, nome);
      const st = fs.statSync(p);
      if (!st.isFile()) continue;
      ficheiros += 1;
      bytes += st.size;
      if (!criada || st.birthtimeMs < criada) criada = st.birthtimeMs;
      if (!actualizada || st.mtimeMs > actualizada) actualizada = st.mtimeMs;
    }
  } catch {
    /* sem permissões de leitura */
  }
  return {
    existe,
    credenciais: temCredenciais(dir),
    numero: numeroDaSessao(dir),
    ficheiros,
    bytes,
    criada: criada ? new Date(criada).toISOString() : null,
    actualizada: actualizada ? new Date(actualizada).toISOString() : null,
  };
}

/** Apaga todos os ficheiros da sessão (equivale a "terminar sessão"). */
function eliminarSessao(dir) {
  let apagados = 0;
  if (!fs.existsSync(dir)) return apagados;
  for (const nome of fs.readdirSync(dir)) {
    const p = path.join(dir, nome);
    try {
      const st = fs.statSync(p);
      if (st.isDirectory()) {
        fs.rmSync(p, { recursive: true, force: true });
        apagados += 1;
      } else {
        fs.unlinkSync(p);
        apagados += 1;
      }
    } catch {
      /* ignora ficheiros em uso */
    }
  }
  return apagados;
}

/** Cópia de segurança da sessão (ex.: antes de reiniciar o serviço). */
function copiarSessao(dir, destino) {
  if (!fs.existsSync(dir)) return null;
  fs.mkdirSync(destino, { recursive: true });
  const alvo = path.join(destino, `sessao-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.cpSync(dir, alvo, { recursive: true });
  return alvo;
}

/** Normaliza um número de telefone para o formato aceite no emparelhamento. */
function numeroParaPareamento(entrada) {
  const digitos = String(entrada || '').replace(/[^\d]/g, '');
  if (digitos.length < 8 || digitos.length > 15) {
    throw new Error('Número inválido: indique o indicativo + número (ex.: 258841234567).');
  }
  return digitos;
}

module.exports = {
  FICHEIRO_CREDENCIAIS,
  credenciais,
  temCredenciais,
  numeroDaSessao,
  estadoSessao,
  eliminarSessao,
  copiarSessao,
  numeroParaPareamento,
};
