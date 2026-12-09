# Worker R2 — MIP Documentos

Faz upload/download de anexos no **Cloudflare R2**, usado pelo frontend em vez do Supabase Storage.

## 1. Criar o bucket R2

1. [Cloudflare Dashboard](https://dash.cloudflare.com) → **R2 Object Storage** → **Create bucket**
2. Nome sugerido: `mip-documentos`
3. Em **Settings** do bucket:
   - **Public access**: activar *Allow Access* **ou** ligar um domínio personalizado (ex.: `docs.mip.co.mz`)
   - Anote o URL público (ex.: `https://pub-xxxxx.r2.dev` ou o domínio custom)

## 2. Instalar e configurar o Worker

```bash
cd workers/r2-upload
npm install -g wrangler
npx wrangler login
```

Edite `wrangler.toml` e confirme o `bucket_name`.

Defina o segredo de upload (o mesmo valor que vai no `config.js`):

```bash
npx wrangler secret put UPLOAD_SECRET
# cole uma string longa e aleatória (ex.: openssl rand -hex 32)
```

Publicar:

```bash
npx wrangler deploy
```

Anote o URL do Worker (ex.: `https://mip-documentos-r2.<conta>.workers.dev`).

## 3. Configurar o frontend (`config.js`)

```js
var R2_UPLOAD_URL  = 'https://mip-documentos-r2.<conta>.workers.dev';
var R2_PUBLIC_URL  = 'https://pub-xxxxx.r2.dev';  // ou domínio custom
var R2_UPLOAD_SECRET = 'o-mesmo-segredo-do-worker';
```

Se `R2_UPLOAD_URL` e `R2_PUBLIC_URL` estiverem preenchidos, o app **usa R2**.  
Caso contrário, continua a usar o Supabase Storage (fallback).

## 4. Fluxo

1. Utilizador anexa PDF/imagem no browser
2. Ao guardar, o frontend faz `PUT` para o Worker com o ficheiro + `Authorization: Bearer <secret>`
3. O Worker grava no R2 e devolve OK
4. O caminho (`doc_123_ficheiro.pdf`) fica guardado na tabela Supabase (`documents.anexo` / `renewals.anexo`)
5. A URL pública é `R2_PUBLIC_URL + '/' + path`

## Notas de segurança

- O `UPLOAD_SECRET` está no `config.js` (visível no browser). É suficiente para uma app **interna de equipa**, mas **não** para um site público aberto.
- Para reforçar: valide o JWT do Supabase no Worker (header `X-Supabase-Token` já é enviado).
- Limite de 2 MB por ficheiro (igual ao frontend).
