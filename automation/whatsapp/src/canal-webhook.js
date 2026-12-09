'use strict';

/**
 * Canal WhatsApp oficial (Meta Cloud API / qualquer gateway HTTP compatível).
 *
 * Em vez de manter uma sessão de telemóvel, envia mensagens por HTTPS para um
 * gateway que fale o formato da WhatsApp Cloud API:
 *
 *   POST {WHATSAPP_WEBHOOK_URL}
 *   { "messaging_product": "whatsapp", "to": "<grupo@g.us>", "type": "text",
 *     "text": { "body": "..." } }
 *
 * Funciona com a Cloud API da Meta (para grupos é preciso um gateway, ex.:
 * n8n, Evolution API, Twilio ou um fornecedor local).
 */

class CanalWebhook {
  constructor({ config, logger = console, fetchImpl } = {}) {
    this.config = config;
    this.log = logger;
    this.fetch = fetchImpl || globalThis.fetch;
    if (typeof this.fetch !== 'function') throw new Error('CanalWebhook: fetch indisponível.');
    this.url = config.webhook.url;
    this.token = config.webhook.token;
    this.grupoJid = config.grupo && config.grupo.jid ? config.grupo.jid : '';
  }

  jid() {
    return this.grupoJid;
  }

  async enviar(destino, texto) {
    const jid = destino || this.grupoJid;
    if (!jid) throw new Error('Nenhum grupo de destino configurado.');
    const corpo = {
      messaging_product: 'whatsapp',
      recipient_type: 'group',
      to: jid,
      type: 'text',
      text: { body: String(texto || ''), preview_url: false },
    };
    const resposta = await this.fetch(this.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify(corpo),
    });
    if (!resposta.ok) {
      const detalhe = await resposta.text().catch(() => '');
      throw new Error(`Gateway WhatsApp ${resposta.status}: ${detalhe.slice(0, 300)}`);
    }
    return resposta.json().catch(() => ({}));
  }

  async desligar() {
    /* nada a fechar */
  }
}

module.exports = { CanalWebhook };
