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

Pré-requisitos: **Node.js 20 ou 22 LTS**. Em Windows Server, instale o
instalador x64 de [nodejs.org](https://nodejs.org) e confirme com `node -v`.

```powershell
cd automation\whatsapp
npm install                 # Baileys 7 (ESM) + qrcode + qrcode-terminal
Copy-Item .env.example .env
notepad .env                # preencha os valores (abaixo)
```

Em Linux/macOS os mesmos comandos funcionam com `cp` e um editor à escolha.

> Se `npm install` falhar por certificado em redes corporativas (proxy com
> inspeção TLS), configure o CA da empresa ou use
> `npm config set strict-ssl false` apenas nesse servidor.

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
| `WHATSAPP_DIR_LOGS` | não | Pasta dos logs diários — omissão `./logs` |
| `LOG_NIVEL` | não | `debug` \| `info` \| `warn` \| `error` \| `silent` |

### 2. Ligar o WhatsApp (primeira vez) — Baileys

Há **dois caminhos**; ambos criam a mesma sessão em `automation/whatsapp/sessao/`
(ignorada pelo Git), reutilizada em todos os arranques seguintes.

**A) QR code**

```bash
npm run qr        # mostra o QR no terminal
# ou
npm start         # e abra o painel em http://localhost:3001 → «📱 Mostrar QR code»
```

No telemóvel: **WhatsApp → Dispositivos ligados → Ligar dispositivo** e leia o QR.

No Windows Server use os atalhos: `scripts\windows\ligar-whatsapp.cmd` (QR),
`ligar-whatsapp.cmd 258841234567` (código), `ver-grupos.cmd`, `iniciar-bot.cmd`
e `estado-bot.cmd`.

**B) Código de emparelhamento (8 dígitos) — melhor em servidor sem ecrã**

```bash
npm run pareamento -- --numero 258841234567
# imprime por exemplo: Código de emparelhamento: ABCD-1234
```

No telemóvel: **WhatsApp → Dispositivos ligados → Ligar com número de telefone**
e introduza o código. Também está disponível no painel (campo «Emparelhar por número»).

Gestão da sessão:

```bash
npm run sessao             # onde está a sessão, número, quando foi actualizada
npm run terminar-sessao    # apaga a sessão (equivalente a desligar o dispositivo)
```

Depois de ligado, descubra o grupo:

```bash
npm run grupos             # lista grupos: nome, JID e nº de membros
```

- copie o JID para `WHATSAPP_GRUPO_JID`; ou
- no painel: **👥 Listar grupos → Usar este**; ou
- no próprio grupo, envie `!mip grupo`.

> Só um processo pode usar a mesma sessão. Não corra `npm start` e
> `npm run qr` ao mesmo tempo sobre a mesma pasta `sessao/`.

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
a partir da hora configurada. Se a ligação cair, o bot tenta reconectar com
espera progressiva (até 8 tentativas) e retoma os avisos automaticamente.

### Manter a correr 24/7 — Windows Server (Node.js nativo, sem Docker)

Requisitos: **Windows Server 2016+** e **Node.js 20 ou 22 LTS** (x64) instalado
a partir de [nodejs.org](https://nodejs.org) — inclui `npm`.

```powershell
# 1. Obter o código
git clone https://github.com/mipdocumentos/Mip-Documentos.git C:\MipDocumentos
cd C:\MipDocumentos\automation\whatsapp

# 2. Dependências e configuração
npm install
Copy-Item .env.example .env
notepad .env          # SUPABASE_SERVICE_ROLE_KEY, grupo, números de gestor

# 3. Ligar o WhatsApp (uma única vez)
.\scripts\windows\ligar-whatsapp.cmd 258841234567   # código de 8 dígitos
#   ou, com QR:  .\scripts\windows\ligar-whatsapp.cmd

# 4. Descobrir o grupo e guardar o JID no .env (WHATSAPP_GRUPO_JID=...@g.us)
.\scripts\windows\ver-grupos.cmd

# 5. Instalar como Serviço do Windows (arranca com o servidor)
#    PowerShell COMO ADMINISTRADOR:
powershell -ExecutionPolicy Bypass -File .\scripts\windows\instalar-servico.ps1
```

O serviço `MipDocumentosWhatsApp` arranca automaticamente com o Windows e é
reiniciado pelo próprio Windows se o processo terminar (1 min, depois 5 min).

Gestão:

```powershell
Get-Service MipDocumentosWhatsApp            # estado
Start-Service MipDocumentosWhatsApp          # iniciar
Stop-Service  MipDocumentosWhatsApp          # parar
Restart-Service MipDocumentosWhatsApp        # reiniciar (após alterar .env)
.\scripts\windows\estado-bot.cmd           # diagnóstico completo
Get-Content .\logs\bot-$(Get-Date -f yyyy-MM-dd).log -Tail 50 -Wait   # logs
```

Para remover o serviço (a sessão do WhatsApp é mantida):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\windows\desinstalar-servico.ps1
# com remoção das credenciais:  ... -ApagarSessao
```

**Notas específicas do Windows**

| Tema | O que fazer |
|---|---|
| Consola | Um Serviço não tem janela: os logs vão para `logs\bot-AAAA-MM-DD.log` (rotação de 14 dias) |
| Firewall | O painel escuta em `0.0.0.0:3001`; liberte a porta só na rede interna: `New-NetFirewallRule -DisplayName "MIP WhatsApp" -Direction Inbound -LocalPort 3001 -Protocol TCP -Action Allow` |
| Suspensão/energia | Em servidor, defina o plano de energia em «Alto desempenho» para o processo não ser suspenso |
| Conta do serviço | Por omissão corre como `LocalSystem`; use `-Conta "DOMINIO\mipbot"` para uma conta dedicada (precisa de acesso de escrita a `sessao\`, `dados\` e `logs\`) |
| Actualizar o bot | `cd C:\MipDocumentos && git pull && cd automation\whatsapp && npm install`, depois `Restart-Service MipDocumentosWhatsApp` (a sessão mantém-se) |
| Antivírus | Adicione `C:\MipDocumentos\automation\whatsapp\sessao` às exclusões: está em escrita constante e não deve ser analisado |

**Alternativas de execução contínua**

- Janela manual: `scripts\windows\iniciar-bot.cmd` (duplo clique) — útil só para testes.
- Agendador de Tarefas (se não quiser usar serviços): tarefa «Ao iniciar o
  computador», programa `node.exe`, argumentos `src\index.js`, «Iniciar em»
  `C:\MipDocumentos\automation\whatsapp`, com «Reiniciar a cada falha».
- Cron/serviço externo: `npm run ronda` com `WHATSAPP_CANAL=webhook`.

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

Rotas:

| Rota | Efeito |
|---|---|
| `GET /health` | estado do processo, da ligação e da sessão (sem segredos) |
| `GET /api/estado` | contadores 🔴/🟠/🟡/🟢, pendentes e resumo por empresa |
| `POST /api/enviar` | envia já o resumo ao grupo |
| `POST /api/ronda` | corre uma ronda completa |
| `GET /api/grupos` | grupos do número (Baileys) |
| `POST /api/grupo` | define o grupo por JID ou link de convite |
| `GET /api/qr` | QR em imagem (dataURL) + estado da sessão |
| `POST /api/pareamento` | gera código de 8 dígitos (`{"numero":"25884..."}`) |
| `POST /api/sessao/terminar` | termina a sessão e apaga as credenciais |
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
npm test        # 32 testes: risco, mensagens, agendador, comandos, bot, sessão/QR
npm run check   # sintaxe + testes
```

## Requisitos por plataforma

| Sistema | Como correr | Notas |
|---|---|---|
| **Windows Server 2016+** | Serviço do Windows (`scripts/windows/instalar-servico.ps1`) | Sem Docker. Logs em `logs\`; controlo por `Get-Service`/`sc.exe` |
| Windows 10/11 (teste) | `scripts/windows/iniciar-bot.cmd` | Janela aberta; fechar a janela pára o bot |
| Linux (VPS) | `systemd`, `pm2` ou `nohup node src/index.js` | Node 20/22 |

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
│   ├── canal-baileys.js sessão de WhatsApp (QR, pareamento, reconexão)
│   ├── sessao.js        inspecção/limpeza da sessão em disco
│   ├── qr.js            QR code em imagem para o painel
│   ├── canal-webhook.js gateway HTTP (Cloud API)
│   ├── servidor.js      painel/API do bot
│   ├── demo.js          dados de exemplo (--demo)
│   ├── config.js        leitura do .env
│   ├── flags.js         silenciar/ativar
│   └── logger.js
├── publico/index.html   painel de operação
├── scripts/
│   ├── preview.js       pré-visualização das mensagens
│   └── windows/         scripts nativos do Windows Server
│       ├── instalar-servico.ps1     instala o Serviço do Windows
│       ├── desinstalar-servico.ps1  remove o serviço
│       ├── iniciar-bot.cmd          arranque manual (janela)
│       ├── ligar-whatsapp.cmd       QR ou código de emparelhamento
│       ├── ver-grupos.cmd           lista grupos / JID
│       └── estado-bot.cmd           diagnóstico completo
├── logs/                logs diários (gerado, ignorado pelo Git)
├── tests/bot.test.js    32 testes
└── .env.example
```
