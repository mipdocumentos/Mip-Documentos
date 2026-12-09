'use strict';

/**
 * Cliente mínimo para a API REST do Supabase (PostgREST).
 *
 * Usa a chave `service_role`: corre apenas no servidor (bot/Edge Function) e
 * permite ler `documents` + `companies` sem depender de sessões de utilizador.
 * NUNCA deve ser colocada no `config.js` nem enviada ao browser.
 */

const PAGINA = 1000;

class ErroSupabase extends Error {
  constructor(mensagem, status, detalhe) {
    super(mensagem);
    this.name = 'ErroSupabase';
    this.status = status;
    this.detalhe = detalhe;
  }
}

function criarCliente(opcoes = {}) {
  const url = String(opcoes.url || '').replace(/\/+$/, '');
  const chave = opcoes.serviceKey || opcoes.chave || '';
  const fetchImpl = opcoes.fetch || globalThis.fetch;
  const espera = opcoes.espera || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const tentativas = Number(opcoes.tentativas || 3);

  if (!url || !chave) throw new Error('Supabase: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios.');
  if (typeof fetchImpl !== 'function') throw new Error('Supabase: fetch indisponível neste ambiente (Node >= 18).');

  const cabecalhos = {
    apikey: chave,
    Authorization: `Bearer ${chave}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  async function pedido(caminho, init = {}) {
    let ultimoErro = null;
    for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
      try {
        const resposta = await fetchImpl(`${url}/rest/v1/${caminho}`, {
          ...init,
          headers: { ...cabecalhos, ...(init.headers || {}) },
        });
        const texto = await resposta.text();
        let corpo = null;
        if (texto) {
          try {
            corpo = JSON.parse(texto);
          } catch {
            corpo = texto;
          }
        }
        if (!resposta.ok) {
          const detalhe = (corpo && (corpo.message || corpo.hint || corpo.details)) || texto || resposta.statusText;
          const erro = new ErroSupabase(`Supabase ${resposta.status}: ${detalhe}`, resposta.status, corpo);
          // 4xx (excepto 429) não melhora com retry.
          if (resposta.status < 500 && resposta.status !== 429) throw erro;
          ultimoErro = erro;
        } else {
          return corpo;
        }
      } catch (e) {
        if (e instanceof ErroSupabase && e.status && e.status < 500 && e.status !== 429) throw e;
        ultimoErro = e;
      }
      if (tentativa < tentativas) await espera(400 * tentativa);
    }
    throw ultimoErro || new Error('Supabase: pedido falhou.');
  }

  /** Consulta simples com paginação automática. */
  async function seleccionar(tabela, consulta = '', opcoes2 = {}) {
    const resultados = [];
    const limite = opcoes2.limite || PAGINA;
    let inicio = 0;
    for (;;) {
      const params = new URLSearchParams(consulta);
      params.set('limit', String(limite));
      params.set('offset', String(inicio));
      const pagina = await pedido(`${tabela}?${params.toString()}`, {
        headers: { Range: `${inicio}-${inicio + limite - 1}`, 'Range-Unit': 'items' },
      });
      if (!Array.isArray(pagina)) return pagina;
      resultados.push(...pagina);
      if (pagina.length < limite) break;
      inicio += limite;
      if (inicio > 100000) break; // protecção
    }
    return resultados;
  }

  async function inserir(tabela, registos) {
    const lista = Array.isArray(registos) ? registos : [registos];
    if (!lista.length) return [];
    return pedido(tabela, {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(lista),
    });
  }

  async function upsert(tabela, registos, onConflict) {
    const lista = Array.isArray(registos) ? registos : [registos];
    if (!lista.length) return [];
    const params = new URLSearchParams();
    if (onConflict) params.set('on_conflict', onConflict);
    const sufixo = params.toString() ? `?${params}` : '';
    return pedido(`${tabela}${sufixo}`, {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify(lista),
    });
  }

  async function actualizar(tabela, filtro, dados) {
    return pedido(`${tabela}?${filtro}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(dados),
    });
  }

  async function apagar(tabela, filtro) {
    return pedido(`${tabela}?${filtro}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  }

  async function rpc(nome, argumentos = {}) {
    return pedido(`rpc/${nome}`, { method: 'POST', body: JSON.stringify(argumentos) });
  }

  /** Documentos com o nome da empresa, prontos para o motor de risco. */
  async function documentos(opcoes3 = {}) {
    const consulta = new URLSearchParams();
    consulta.set('select', 'id,tipo,num,ent,empresa_id,val,emi,per,valor,resp,loc,obs,anexo,created_at,companies(nome)');
    if (opcoes3.ate) consulta.set('val', `lte.${opcoes3.ate}`);
    if (opcoes3.se) consulta.set('val', [`gte.${opcoes3.se}`, ...(opcoes3.ate ? [`lte.${opcoes3.ate}`] : [])].join(','));
    consulta.set('order', 'val.asc');
    return seleccionar('documents', consulta.toString(), { limite: opcoes3.limite || 1000 });
  }

  async function empresas() {
    return seleccionar('companies', 'select=id,nome,nuit,cont,loc&order=nome.asc');
  }

  return { url, pedido, seleccionar, inserir, upsert, actualizar, apagar, rpc, documentos, empresas };
}

module.exports = { criarCliente, ErroSupabase, PAGINA };
