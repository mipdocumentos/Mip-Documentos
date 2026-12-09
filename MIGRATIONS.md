# Migrations Supabase

A aplicação publicada pela Vercel vive na raiz. As migrações ficam centralizadas em `supabase/migrations/`.

| Ficheiro | Conteúdo |
|---|---|
| `20261208000100_tabelas_base.sql` | Tabelas + estrutura base |
| `20261208000200_seguranca_rls.sql` | Função `is_gestor()` e políticas RLS |
| `20261208000300_storage_anexos.sql` | Bucket `documentos` e políticas de storage |
| `20261208000400_auth_profile_autoprovision.sql` | Perfil de operador automático para contas Auth novas e associação de contas existentes |
| `20261209000100_whatsapp_bot.sql` | Bot de WhatsApp: estado de avisos, histórico de envios, fila de relatórios e trigger de actualização de documentos |

## Aplicação

Para configuração nova, pode executar `supabase/schema-producao.sql` inteiro pelo SQL Editor. Para projecto já gerido por migrations, use Supabase CLI:

```bash
supabase login
supabase link --project-ref O-SEU-PROJECT-REF
supabase db push
```

Faça backup antes de aplicar alterações num projecto com dados reais. Este repositório não configura deploy automático de migrations via GitHub Actions.
