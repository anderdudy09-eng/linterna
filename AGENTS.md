# Linterna — guia para agentes de código

App React 19 + TanStack Start (Vite, Nitro/Vercel) + Tailwind v4. Local-first (IndexedDB).
Servidor para: login (Better Auth, `src/lib/auth/`), IA (`ai.functions.ts`, Gemini), importação por link e cota (Postgres).

## Comandos
- `npm run dev` (porta 8080) · `npm run build` · `npm run typecheck` · `npm run lint` · `npm test`
- Antes de entregar: typecheck, lint, test e build verdes.

## Mapa
- `src/components/linterna/` telas (app, editor, stage, record, library, takes, studio, home)
- `src/lib/linterna/` regras e utilitários (testes `*.test.ts` ao lado; rodam com `node --experimental-strip-types`)
- `src/styles.css` tokens e sistema de botões (`.btn` + `btn-primary|secondary|ghost|destructive`, `btn-sm`, `btn-icon`)
- `migrations/` SQL da cota; `scripts/migrate.mjs` aplica no build quando há `DATABASE_URL`

## Regras
- Reutilize o sistema de botões; não crie valores soltos de altura/raio. Ícone sem texto exige `aria-label`.
- Selecionado = `aria-pressed`/`aria-current`/`aria-expanded` (o amarelo cheio é só do primário).
- Não use `aria-pressed` em seletores de modo do Palco: `scripts/linterna-e2e.mjs` depende da ordem dos `button[aria-pressed]`.
- Segredos só em variáveis de ambiente do servidor. Nunca no código nem em `VITE_*`.
- IA: lógica pura em `src/lib/linterna/ai-gemini.ts` (testes sem rede). Não envie `temperature`/`topP`/`topK` (ignorados nos modelos 3.6+).
- Login: `src/lib/auth/server.ts` (só servidor) e `client.ts`. Mudou plugin ou opção do Better Auth? Regere a migração (`getMigrations`) e crie um novo arquivo em `migrations/`.
- `ai.functions.ts` exige sessão antes da cota. Nova função de servidor que gasta dinheiro deve fazer o mesmo.
- Variáveis de ambiente: `.env.example`. Os scripts carregam o `.env` com `node --env-file-if-exists`.
