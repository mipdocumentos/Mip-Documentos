// Testes unitários da lógica pura da app (sem browser, sem dependências).
// Extrai as funções de js/app.js e avalia-as num VM
// com a data "hoje" fixada, para resultados determinísticos.
//
// Correr: npm test   (requer Node >= 18)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const HTML_FILES = ['index.html'];
const CONFIG_FILES = ['config.js'];

function readHtml(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function appScript() {
  return fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
}

// Extrai `function NAME(...) { ... }` com contagem de chavetas.
function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `função ${name} não encontrada`);
  const open = src.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`função ${name} sem fecho`);
}

// Extrai `const NAME = ...;` com contagem de profundidade de parênteses.
function extractConst(src, name) {
  const start = src.indexOf(`const ${name}=`);
  assert.ok(start >= 0, `const ${name} não encontrada`);
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ';' && depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`const ${name} sem fecho`);
}

// Carrega as funções puras num contexto VM com "hoje" fixo em 2026-12-08.
function loadPure() {
  const src = appScript();
  const ctx = { console };
  vm.createContext(ctx);
  for (const name of ['MESES', 'CAT', 'fmt', 'dmy']) {
    ctx[name] = vm.runInContext(extractConst(src, name) + `\n${name};`, ctx);
  }
  for (const name of ['hoje', 'esc', 'safeName', 'fmtD', 'estado', 'calcVenc']) {
    vm.runInContext(extractFunction(src, name), ctx);
  }
  // Fixa "hoje" — estado()/calcVenc() resolvem hoje() no momento da chamada.
  ctx.hoje = () => new Date(2026, 11, 8);
  return ctx;
}

const app = loadPure();
const { estado, calcVenc, fmt, dmy, esc, safeName, CAT } = app;

// ---------- estado() ----------
test('estado: expirado / crítico / atenção / OK (limites)', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(estado('2026-12-07', 'Taxa de Letreiro'))), { k: 'red', t: 'Expirado', dias: -1 });
  assert.deepEqual(JSON.parse(JSON.stringify(estado('2026-12-08', 'Taxa de Letreiro'))), { k: 'orange', t: 'Crítico', dias: 0 });
  assert.equal(estado('2026-12-23', 'Taxa de Letreiro').k, 'orange'); // +15
  assert.equal(estado('2026-12-24', 'Taxa de Letreiro').k, 'yellow'); // +16
  assert.equal(estado('2027-01-07', 'Taxa de Letreiro').k, 'yellow'); // +30
  assert.equal(estado('2027-01-08', 'Taxa de Letreiro').k, 'green'); // +31
});

test('estado: regra de 90 dias para estrangeiros', () => {
  const tipo = 'Contrato de Mão de Obra Estrangeira';
  assert.equal(estado('2027-01-07', tipo).k, 'orange'); // +30 ainda crítico
  assert.equal(estado('2027-01-08', tipo).k, 'yellow'); // +31 atenção
  assert.equal(estado('2027-03-08', tipo).k, 'yellow'); // +90 atenção
  assert.equal(estado('2027-03-09', tipo).k, 'green'); // +91 OK
});

test('estado: data inválida/vazia não explode nem finge OK', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(estado('', 'Taxa de Letreiro'))), { k: 'yellow', t: 'Sem data', dias: 0 });
  assert.equal(estado('lixo', 'Taxa de Letreiro').t, 'Sem data');
  assert.equal(estado(null, 'Taxa de Letreiro').t, 'Sem data');
});

// ---------- calcVenc() ----------
test('calcVenc: IVA crédito vence dia 15 do mês seguinte', () => {
  const d = { tipo: 'Declaração de IVA', regime: 'IVA — Crédito (vence dia 15)' };
  assert.equal(calcVenc(d, '2026-12-08'), '2027-01-15');
  assert.equal(calcVenc(d, '2026-11-20'), '2026-12-15');
});

test('calcVenc: IVA pagamento vence no último dia do mês seguinte', () => {
  const d = { tipo: 'Declaração de IVA', regime: 'IVA — Pagamento (vence último dia)' };
  assert.equal(calcVenc(d, '2026-12-08'), '2027-01-31');
  assert.equal(calcVenc(d, '2026-01-15'), '2026-02-28'); // 2026 não é bissexto
});

test('calcVenc: IRPC trimestral usa os vencimentos trimestrais', () => {
  const d = { tipo: 'Declaração de IRPC' };
  assert.equal(calcVenc(d, '2026-05-01'), '2026-07-31');
  assert.equal(calcVenc(d, '2026-12-08'), '2027-01-31');
});

test('calcVenc: periodicidade Mensal/Trimestral/Anual a partir de val', () => {
  assert.equal(calcVenc({ tipo: 'Taxa de Letreiro', per: 'Mensal', val: '2026-12-20' }, '2026-12-08'), '2027-01-20');
  assert.equal(calcVenc({ tipo: 'Taxa de Letreiro', per: 'Trimestral', val: '2026-10-30' }, '2026-12-08'), '2027-01-30');
  assert.equal(calcVenc({ tipo: 'Taxa de Letreiro', per: 'Anual', val: '2026-06-15' }, '2026-12-08'), '2027-06-15');
});

test('calcVenc: base inválida usa hoje (não rebenta)', () => {
  const d = { tipo: 'Declaração de IVA', regime: 'IVA — Crédito (vence dia 15)' };
  assert.equal(calcVenc(d, 'lixo'), '2027-01-15');
  assert.equal(calcVenc(d), '2027-01-15');
});

// ---------- fmt() / dmy() ----------
test('fmt: zero mostra 0,00 MZN (não traço)', () => {
  const norm = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
  assert.equal(norm(fmt(0)), '0,00 MZN');
  assert.equal(norm(fmt(35000)), '35 000,00 MZN');
  assert.equal(norm(fmt('1234.5')), '1234,50 MZN');
  assert.equal(fmt('abc'), '—');
  assert.equal(fmt(undefined), '—');
});

test('dmy: formata e protege contra datas inválidas', () => {
  assert.equal(dmy('2026-12-25'), '25 Dez 2026');
  assert.equal(dmy(''), '—');
  assert.equal(dmy('lixo'), '—');
  assert.equal(dmy(null), '—');
});

// ---------- esc() / safeName() ----------
test('esc: neutraliza HTML/JS injetado', () => {
  assert.equal(esc('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(esc('a"b\'c&d'), 'a&quot;b&#39;c&amp;d');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(42), '42');
});

test('safeName: remove path traversal e caracteres especiais', () => {
  const n = safeName('../../etc/passwd');
  assert.ok(!n.includes('/'), n);
  assert.ok(!n.startsWith('.'), n);
  assert.equal(safeName('meu ficheiro (1).pdf'), 'meu_ficheiro_1_.pdf');
  assert.equal(safeName(''), 'anexo');
});

// ---------- CAT() ----------
test('CAT: classifica por tipo de documento', () => {
  const plain = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(CAT('Taxa de Letreiro')), ['Municipal', 'cm']);
  assert.deepEqual(plain(CAT('Declaração de IVA')), ['Fiscal / Laboral', 'cf']);
  assert.deepEqual(plain(CAT('NUIT')), ['Fiscal / Laboral', 'cf']);
  assert.deepEqual(plain(CAT('Outro')), ['Institucional', 'ci']);
});

// ---------- Integridade dos ficheiros ----------
test('a aplicação canónica tem esc() e JavaScript sintacticamente válido', () => {
  for (const rel of HTML_FILES) {
    const html = readHtml(rel);
    const js = appScript();
    assert.ok(js.includes('function esc('), `${rel}: esc() em falta`);
    assert.doesNotThrow(() => new vm.Script(js), `${rel}: JS inválido`);
  }
});

test('supabase-js está fixado numa versão exacta com SRI', () => {
  for (const rel of ['index.html']) {
    const html = readHtml(rel);
    assert.match(html, /@supabase\/supabase-js@\d+\.\d+\.\d+\/dist\/umd\/supabase\.js/, `${rel}: versão não fixada`);
    assert.match(html, /integrity="sha384-[A-Za-z0-9+/=]+"/, `${rel}: SRI em falta`);
    assert.match(html, /crossorigin="anonymous"/, `${rel}: crossorigin em falta`);
  }
});

test('todos os ids referenciados no JS existem no HTML', () => {
  for (const rel of HTML_FILES) {
    const html = readHtml(rel);
    const defined = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    const used = new Set([...appScript().matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]));
    const missing = [...used].filter((id) => !defined.has(id));
    assert.deepEqual(missing, [], `${rel}: ids em falta: ${missing.join(', ')}`);
  }
});

test('login Supabase exige Auth e perfil associado por auth_id', () => {
  const html = appScript();
  assert.match(html, /SB\.auth\.signInWithPassword\(\{email:emailV,password:p\}\)/);
  assert.match(html, /\.eq\('auth_id',data\.user\.id\)\.maybeSingle\(\)/);
  assert.match(html, /falta associar este utilizador a um perfil/);
  assert.match(html, /política RLS de app_users/);
});

test('Supabase Auth provisiona perfis como operador e preserva papéis existentes', () => {
  const migration = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261208000400_auth_profile_autoprovision.sql'), 'utf8');
  const schema = fs.readFileSync(path.join(ROOT, 'supabase/schema-producao.sql'), 'utf8');
  for (const sql of [migration, schema]) {
    assert.match(sql, /after insert on auth\.users/i);
    assert.match(sql, /'operador'/);
    assert.match(sql, /where public\.app_users\.auth_id is null/i);
    assert.match(sql, /revoke all on function public\.handle_auth_user_profile\(\) from public, anon, authenticated/i);
  }
});

test('config.js é JS válido com URL Supabase bem formada', () => {
  for (const rel of CONFIG_FILES) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.doesNotThrow(() => new vm.Script(src), `${rel}: sintaxe inválida`);
    const ctx = {};
    vm.runInNewContext(src, ctx);
    if (ctx.SUPABASE_URL && !ctx.SUPABASE_URL.includes('O-SEU-PROJECTO')) {
      assert.match(ctx.SUPABASE_URL, /^https:\/\/[a-z0-9-]+\.supabase\.co$/, `${rel}: URL inválida`);
    }
    assert.ok(typeof ctx.SUPABASE_ANON_KEY === 'string' && ctx.SUPABASE_ANON_KEY.length > 0, `${rel}: chave em falta`);
  }
});


test('HTML carrega CSS e JS separados sem código inline', () => {
  const html = readHtml('index.html');
  assert.match(html, /href="css\/styles\.css"/);
  assert.match(html, /src="js\/app\.js"/);
  assert.match(html, /src="storage-r2\.js"/);
  assert.doesNotMatch(html, /<style[\s>]|<script\s*>|\sstyle="|\son(?:click|change|input|keydown)="/i);
  for (const match of html.matchAll(/data-bind-(click|change|input|keydown)="(\d+)"/g)) {
    assert.ok(appScript().includes(`[data-bind-${match[1]}="${match[2]}"]`));
  }
});

test('dados são carregados após login ou restauração da sessão', () => {
  const js = appScript();
  assert.match(js, /whoAmI\(\);await loadFromDB\(\)/);
  assert.doesNotMatch(js, /gestor123|rh123|conta123/);
});

test('layout inclui alternativas para ecrãs pequenos e conteúdo largo', () => {
  const html = readHtml('index.html');
  const css = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1\.0"/);
  assert.match(css, /@media\s*\(max-width:\s*1400px\)/);
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /\.table-scroll,\s*\.calendar-scroll\s*\{\s*overflow-x:\s*auto/);
  assert.match(html, /class="tblwrap table-scroll" tabindex="0" role="region"/);
  assert.match(html, /class="calendar-scroll" tabindex="0" role="region"/);
});

test('controlos principais têm nomes acessíveis e anexos podem ser seleccionados pelo teclado', () => {
  const html = readHtml('index.html');
  assert.match(html, /<nav aria-label="Navegação principal">/);
  assert.match(html, /aria-label="Mês anterior"/);
  assert.match(html, /aria-label="Mês seguinte"/);
  for (const id of ['fBox', 'rBox']) {
    assert.match(html, new RegExp(`<button type="button" class="filebox" id="${id}"`));
  }
  for (const id of ['fEmp', 'fVal', 'rData', 'rVenc', 'cNome']) {
    assert.match(html, new RegExp(`<label[^>]*for="${id}"`));
  }
});

// ---------- Integração WhatsApp ----------
test('app pede relatório ao bot quando cria ou renova documentos', () => {
  const js = appScript();
  assert.match(js, /function notificarWhatsApp\(/, 'função notificarWhatsApp em falta');
  assert.match(js, /from\('whatsapp_pedidos'\)\.insert\(/, 'pedido para whatsapp_pedidos em falta');
  assert.match(js, /notificarWhatsApp\('documento_criado'/, 'notificação de criação em falta');
  assert.match(js, /notificarWhatsApp\('documento_renovado'/, 'notificação de renovação em falta');
  // O pedido nunca deve transportar segredos.
  assert.doesNotMatch(js, /service_role|SUPABASE_SERVICE/);
});

test('aba Relatório tem botão para copiar o resumo para WhatsApp', () => {
  const html = readHtml('index.html');
  const js = appScript();
  assert.match(html, /data-bind-click="30"[^>]*>📲 Resumo para WhatsApp/);
  assert.ok(js.includes('[data-bind-click="30"]'), 'evento do botão WhatsApp em falta');
  assert.match(js, /copiarResumo\(\)/);
  assert.match(js, /function resumoTexto\(/);
  assert.match(js, /Expirados \/ em atraso/);
  assert.match(js, /Críticos \(≤15 dias\)/);
  assert.match(js, /Atenção \(≤30 dias\)/);
});

test('migration do bot de WhatsApp existe e está integrada no schema de produção', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261209000100_whatsapp_bot.sql'), 'utf8');
  const schema = fs.readFileSync(path.join(ROOT, 'supabase/schema-producao.sql'), 'utf8');
  for (const fonte of [sql, schema]) {
    assert.match(fonte, /create table if not exists whatsapp_pedidos/i);
    assert.match(fonte, /create table if not exists whatsapp_avisos/i);
    assert.match(fonte, /create table if not exists whatsapp_envios/i);
    assert.match(fonte, /after insert or update on documents/i);
    assert.match(fonte, /enable row level security/i);
  }
  assert.match(sql, /create policy "whatsapp_pedidos_criar"/);
});

test('bot de WhatsApp não versione credenciais nem sessão', () => {
  const ignorado = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(ignorado, /\.env\b/);
  assert.match(ignorado, /automation\/whatsapp\/sessao\//);
  const exemplo = fs.readFileSync(path.join(ROOT, 'automation/whatsapp/.env.example'), 'utf8');
  assert.match(exemplo, /SUPABASE_SERVICE_ROLE_KEY=/);
  // O exemplo não pode conter uma chave real.
  assert.doesNotMatch(exemplo, /SUPABASE_SERVICE_ROLE_KEY=(eyJ|sb_)/);
});

test('bot de WhatsApp: execução nativa no Windows Server (sem Docker)', () => {
  const raiz = path.join(ROOT, 'automation/whatsapp');
  const win = path.join(raiz, 'scripts/windows');

  // Docker foi retirado do projecto: execução nativa Node.js.
  for (const proibido of ['Dockerfile', 'docker-compose.yml', '.dockerignore']) {
    assert.equal(fs.existsSync(path.join(raiz, proibido)), false, `${proibido} não deve existir`);
  }
  assert.equal(fs.existsSync(path.join(raiz, 'deploy/mip-whatsapp.service')), false, 'unit systemd não deve existir');

  const esperados = ['instalar-servico.ps1', 'desinstalar-servico.ps1', 'iniciar-bot.cmd', 'ligar-whatsapp.cmd', 'ver-grupos.cmd', 'estado-bot.cmd'];
  for (const nome of esperados) {
    assert.ok(fs.existsSync(path.join(win, nome)), `script Windows em falta: ${nome}`);
  }

  const instalar = fs.readFileSync(path.join(win, 'instalar-servico.ps1'), 'utf8');
  assert.match(instalar, /sc\.exe create/, 'deve criar o serviço com sc.exe');
  assert.match(instalar, /start=|start= auto/);
  assert.match(instalar, /failure .*restart/, 'deve configurar reinício automático');
  assert.match(instalar, /npm run pareamento/, 'deve indicar o passo de emparelhamento');
  assert.match(instalar, /Get-Service/, 'deve validar o estado do serviço');
  assert.match(instalar, /Administrador|Administrator/, 'deve exigir privilégios de administrador');

  const iniciar = fs.readFileSync(path.join(win, 'iniciar-bot.cmd'), 'utf8');
  assert.match(iniciar, /node src\\index\.js/);
  assert.match(iniciar, /npm install/, 'deve instalar dependências em falta');

  const ligar = fs.readFileSync(path.join(win, 'ligar-whatsapp.cmd'), 'utf8');
  assert.match(ligar, /--pareamento --numero/, 'deve aceitar o número como argumento');
  assert.match(ligar, /--qr/);

  const estado = fs.readFileSync(path.join(win, 'estado-bot.cmd'), 'utf8');
  assert.match(estado, /health/, 'deve testar /health');
  assert.match(estado, /sc query/);
});

test('bot de WhatsApp: logs em ficheiro para correr sem consola (Serviço Windows)', () => {
  const logger = fs.readFileSync(path.join(ROOT, 'automation/whatsapp/src/logger.js'), 'utf8');
  assert.match(logger, /appendFileSync/, 'deve escrever em ficheiro');
  assert.match(logger, /bot-\$\{dia\}\.log/, 'nome do log por dia');
  assert.match(logger, /maxDias|rotacao|Rotação/i, 'deve prever rotação de logs');

  const config = fs.readFileSync(path.join(ROOT, 'automation/whatsapp/src/config.js'), 'utf8');
  assert.match(config, /WHATSAPP_DIR_LOGS/);
  assert.match(config, /caminhoAbsoluto/, 'caminhos relativos resolvidos a partir da pasta do bot');
});

test('bot de WhatsApp: sessão e credenciais continuam fora do Git', () => {
  const ignorado = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(ignorado, /automation\/whatsapp\/sessao\//);
  assert.match(ignorado, /^\.env$/m);
  // Logs e dados locais também nunca vão para o repositório.
  assert.match(ignorado, /automation\/whatsapp\/dados\//);
  assert.match(ignorado, /automation\/whatsapp\/logs\//);
});
