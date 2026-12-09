// Configuração do Supabase — obter em: https://supabase.com -> O seu projecto -> Settings -> API
// NOTA: a chave "publishable/anon" é pública por desenho (vai no browser).
// Não coloque aqui a chave "service_role" (secreta) — ela nunca deve ir para o cliente.
var SUPABASE_URL = 'https://rquxajfpnpvtzfwqssgu.supabase.co';
var SUPABASE_ANON_KEY = 'sb_publishable_SIsM0wTaxmzvpugP5Tj4dg_WQPn0-gQ';

// ---------- Cloudflare R2 (anexos) ----------
// Preencha depois de criar o bucket + publicar o Worker (ver workers/r2-upload/README.md).
// Enquanto estes valores tiverem "O-SEU" ou estiverem vazios, o app usa Supabase Storage.

var R2_UPLOAD_URL    = 'https://mip-documentos-r2.mipconsultores5.workers.dev';
var R2_PUBLIC_URL    = 'https://pub-05824d91d7384f24ba8375124e658618.r2.dev';
var R2_UPLOAD_SECRET = 'mip-r2-2026-7b41dd66689f1424250b2117d791f87f';

