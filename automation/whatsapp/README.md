# Bot de WhatsApp — MIP DOCUMENTOS

Bot que liga o **grupo da empresa** ao sistema de documentos:

1. **Alertas de vencimento** — resumo diário com o formato usado no painel:

   ```
   🔴 Expirados / em atraso
   0
   🟠 Críticos (≤15 dias)
   0
   🟡 Atenção (≤30 dias)
   0
   🟢 Dentro do prazo
   0
   ```

2. **Relatório imediato de actualização** — assim que um documento é renovado,
   editado ou criado (no painel, no SQL Editor ou pela API), o grupo recebe
   vencimento antes → depois, valor, novo estado e anexo.

3. **Avisos de transição** — quando um documento expira ou entra em estado
   crítico, sai um aviso individual (sem repetir todos os dias).

Regras de risco: **idênticas às da aplicação** (`js/app.js → estado()`).
Documentos de estrangeiros (vistos, autorizações de trabalho, contratos de
mão-de-obra estrangeira) alertam **90 dias** antes.

---

## Como funciona

```
Supabase (documents + companies)
        │  service_role (só no servidor)
        ▼
  motor de risco  ──►  mensagens  ──►  canal WhatsApp  ──►  grupo da empresa
        ▲                                     ▲
  fila whatsapp_pedidos            Baileys (sessão/QR) ou
  (trigger na BD + painel)         gateway HTTP (Cloud API)
```

- **Fila `whatsapp_pedidos`**: o painel web insere aqui um pedido após guardar
  um documento; um *trigger* SQL faz o mesmo para alterações feitas fora do
  painel. O bot consome a fila a cada ronda e envia o relatório.
- **`whatsapp_avisos`**: guarda o último estado de cada documento para não
  repetir avisos; permite detectar agravamentos (ex.: 🟢 → 🔴).
- **`whatsapp_envios`**: histórico de tudo o que foi enviado ao grupo.

## Instalação (5 minutos)

```bash
cd automation/whatsapp
npm install                 # instala Baileys 7 (ESM, Node >= 20) + qrcode-terminal
cp .env.example .env        # preencha os valores (abaixo)
```

> Se `npm install` falhar por certificado em redes corporativas (proxy com
> inspeção TLS), configure o CA da empresa ou use
> `npm config set strict-ssl false` apenas nessa máquina.

No Supabase → **SQL Editor**, execute a migration:

```
supabase/migrations/20261209000100_whatsapp_bot.sql
```

(e, no projecto existente, confirme que `supabase/schema-producao.sql` já foi aplicado).

### 1. Configurar `.env`

| Variável | Obrigatória | Descrição |
|---|---|---|
| `SUPABASE_URL` | sim | URL do projecto |
| `SUPABASE_SERVICE_ROLE_KEY` | sim | Settings → API → `service_role`. **Nunca** no `config.js` |
| `WHATSAPP_CANAL` | não | `baileys` (por omissão) ou `webhook` |
| `WHATSAPP_GRUPO_JID` | recomendado | JID do grupo, termina em `@g.us` |
| `WHATSAPP_GRUPO_CONVITE` | alternativa | `https://chat.whatsapp.com/...` (o bot resolve o JID) |
| `WHATSAPP_ADMIN_NUMEROS` | sim | Números de gestor que podem usar `!mip` (indicativo + número) |
| `WHATSAPP_HORA_ALERTA` | não | Hora (Maputo, 0-23) do resumo diário — omissão `8` |
| `WHATSAPP_MIN_HORAS_DIARIO` | não | Horas mínimas entre resumos — omissão `20` |
| `WHATSAPP_PAINEL_TOKEN` | recomendado | Protege as rotas `/api/*` do painel |
| `WHATSAPP_LINK_PAINEL` | não | Link do painel incluído nas mensagens |

### 2. Ligar o WhatsApp (primeira vez)

```bash
npm run qr        # mostra o QR no terminal
# ou
npm start         # e abra o painel em http://localhost:3001
```

No telemóvel: **WhatsApp → Dispositivos ligados → Ligar dispositivo** e leia o
QR. A sessão fica em `automation/whatsapp/sessao/` (ignorada pelo Git) e é
reutilizada nos arranques seguintes.

Depois de ligado, descubra o grupo:

- no painel: **👥 Listar grupos → Usar este**; ou
- no próprio grupo, envie `!mip grupo` (o bot responde com o JID).

### 3. Primeiro teste

```bash
npm run verificar    # liga ao Supabase e mostra a configuração + pré-visualização
npm run preview      # vê as mensagens no terminal, sem enviar nada
npm run demo         # painel + mensagens de exemplo, sem credenciais
```

`npm run forcar` envia já o resumo ao grupo.

## Uso diário

```bash
npm start            # bot + agendador + painel (deixar a correr)
```

O processo verifica os documentos a cada `WHATSAPP_INTERVALO_MIN` (5 min por
omissão), processa a fila de relatórios e envia o resumo diário uma vez por dia
a partir da hora configurada.

### Comandos no grupo

| Comando | Quem pode | Efeito |
|---|---|---|
| `!mip estado` | membros do grupo autorizado | resumo actual |
| `!mip pendentes` | membros | lista detalhada |
| `!mip grupo` | membros | mostra o JID do grupo |
| `!mip ajuda` | membros | ajuda |
| `!mip enviar` | gestores | envia já o resumo |
| `!mip silenciar` / `!mip ativar` | gestores | liga/desliga avisos automáticos |
| `!mip config` | gestores | configuração em vigor |

## Painel de operação

`http://localhost:3001` (ou o `WHATSAPP_PORTA` definido):

- contadores 🔴/🟠/🟡/🟢 em tempo real;
- QR code para (re)ligar o WhatsApp;
- lista de grupos com botão «Usar este»;
- «Enviar resumo agora» e «Correr ronda»;
- tabela de pendentes e resumo por empresa.

Rotas: `GET /health`, `GET /api/estado`, `POST /api/enviar`, `POST /api/ronda`,
`GET /api/grupos`, `POST /api/grupo`, `GET /api/qr`.
Com `WHATSAPP_PAINEL_TOKEN` definido, `/api/*` exige `Authorization: Bearer <token>`.

## Alternativa sem servidor permanente (cron)

O modo `--ronda` executa uma única verificação e termina — pode ser usado em
GitHub Actions, cron do VPS ou Cloudflare Worker com cron trigger:

```bash
node automation/whatsapp/src/index.js --ronda
```

Exemplo de workflow (guardar os segredos em *Settings → Secrets*):

```yaml
name: Alerta WhatsApp
on:
  schedule: [{ cron: '0 6 * * *' }]   # 08:00 em Maputo
  workflow_dispatch:
jobs:
  alerta:
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: automation/whatsapp } }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm install --omit=dev
      - run: node src/index.js --ronda
        env:
          SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
          SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}
          WHATSAPP_CANAL: webhook
          WHATSAPP_WEBHOOK_URL: ${{ secrets.WHATSAPP_WEBHOOK_URL }}
          WHATSAPP_WEBHOOK_TOKEN: ${{ secrets.WHATSAPP_WEBHOOK_TOKEN }}
          WHATSAPP_GRUPO_JID: ${{ secrets.WHATSAPP_GRUPO_JID }}
```

> Neste modo use `WHATSAPP_CANAL=webhook`: uma sessão Baileys não deve ser
> reutilizada por vários processos em simultâneo.

### Canal `webhook`

Envia `POST` com o formato da WhatsApp Cloud API:

```json
{ "messaging_product": "whatsapp", "recipient_type": "group",
  "to": "1203...@g.us", "type": "text", "text": { "body": "..." } }
```

Compatível com gateways que suportam grupos (n8n, Evolution API, Twilio,
fornecedores locais). A Cloud API oficial da Meta **não** envia para grupos;
para o grupo interno use `baileys` ou um gateway.

## Testes

```bash
cd automation/whatsapp
npm test        # 23 testes: risco, mensagens, agendador, comandos, bot
npm run check   # sintaxe + testes
```

## Segurança

- `SUPABASE_SERVICE_ROLE_KEY` e a sessão do WhatsApp ficam **só no servidor**;
  `automation/whatsapp/.env` e `sessao/` estão no `.gitignore`.
- Valide o JWT do Supabase no Worker (header `X-Supabase-Token` já é enviado).
- Use `WHATSAPP_PAINEL_TOKEN` se o painel estiver exposto fora da rede interna.
- A rota `!mip` aceita apenas o grupo configurado e números em `WHATSAPP_ADMIN_NUMEROS`.
- Ao desligar o dispositivo em WhatsApp → Dispositivos ligados, apague
  `automation/whatsapp/sessao/` e repita o QR.

## Estrutura

```
automation/whatsapp/
├── src/
│   ├── index.js         ponto de entrada (start | --qr | --ronda | --verificar | --demo)
│   ├── bot.js           orquestração (canal + agendador + servidor)
│   ├── risco.js         regra de estado dos documentos (paridade com js/app.js)
│   ├── mensagens.js     textos enviados ao grupo
│   ├── planificador.js  resumo diário, transições e fila de pedidos
│   ├── comandos.js      comandos !mip
│   ├── supabase.js      cliente REST (service_role)
│   ├── estado.js        persistência (avisos, envios, pedidos)
│   ├── canal-baileys.js sessão de WhatsApp por QR
│   ├── canal-webhook.js gateway HTTP (Cloud API)
│   ├── servidor.js      painel/API do bot
│   ├── demo.js          dados de exemplo (--demo)
│   ├── config.js        leitura do .env
│   ├── flags.js         silenciar/ativar
│   └── logger.js
├── publico/index.html   painel de operação
├── scripts/preview.js   pré-visualização das mensagens
├── tests/bot.test.js
└── .env.example
```
