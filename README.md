# Linterna

Teleprompter de estúdio: roteiro, rolagem por ritmo ou voz, câmera e gravação.
Os roteiros e as gravações ficam **neste aparelho** (IndexedDB). A conta identifica você no servidor
(uso da IA); ela **não sincroniza** seus roteiros entre aparelhos.

> **Primeira vez?** Siga o **[GUIA-PASSO-A-PASSO.md](GUIA-PASSO-A-PASSO.md)**: do computador até o app publicado.

## Rodar localmente

    npm ci
    npm run setup            # assistente: gera o segredo, guarda a chave do Gemini e valida tudo (grava o .env)
    npm run dev              # abra http://localhost:8080  (use "localhost": a digital/rosto exige o mesmo host)

Sem `DATABASE_URL`, o app usa um banco local embutido. Em memória ele zera a cada reinício; com
`PGLITE_DIR=.data/pglite` no `.env` as contas sobrevivem.

## Formas de entrar

| Forma | Como funciona |
|---|---|
| **E-mail e senha** | Senha com mínimo de 8 caracteres, guardada só como hash (scrypt). |
| **Digital ou rosto** | Passkey/WebAuthn: o navegador usa Touch ID, Face ID, Windows Hello ou a digital do Android. É um único recurso: o aparelho decide se pede digital ou rosto. Precisa ser ativado em **Ajustes > Conta > Ativar digital ou rosto** (depois de entrar de outra forma). |
| **Google** | Só aparece com `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` configurados. |
| **Visitante** | Sessão sem e-mail. Não pode usar digital/rosto nem Google até criar uma conta. |

Limitações atuais (decisões conscientes):

- **Sem recuperação de senha nem verificação de e-mail**: exigem um provedor de e-mail (ex.: Resend), que ainda não está configurado.
- **Contas não se ligam por e-mail igual** (Google x senha): evita que alguém crie uma conta com o e-mail de outra pessoa e herde o acesso dela. Quem criou com senha entra com senha.
- Uma passkey só vale no domínio onde foi criada.

### Configurar o login com Google

1. Em https://console.cloud.google.com/ crie um projeto e configure a **Tela de consentimento OAuth**.
2. Em **Credenciais > Criar credenciais > ID do cliente OAuth**, tipo **Aplicativo da Web**.
3. Em **URIs de redirecionamento autorizados** adicione:
   - `http://localhost:8080/api/auth/callback/google` (desenvolvimento)
   - `https://SEU-DOMINIO/api/auth/callback/google` (produção)
4. Copie o ID e o segredo para `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.

## IA (Google AI Studio)

1. Gere a chave em https://aistudio.google.com/apikey (grátis, sem cartão).
2. **Local:** no arquivo `.env`, escreva `GEMINI_API_KEY=` seguido da chave (sem aspas nem espaços) e reinicie o `npm run dev`.
3. **Vercel:** *Settings > Environment Variables*, nome `GEMINI_API_KEY`, marque *Sensitive* e salve. As variáveis só valem em um **novo deploy**: faça *Redeploy*.
4. Nunca coloque a chave em variável que comece com `VITE_` (iria para o navegador) nem a envie ao repositório.

O modelo padrão é `gemini-3.5-flash-lite`; troque com `GEMINI_MODEL` (ex.: `gemini-3.8-flash`). A IA e a importação
por link exigem sessão (conta ou visitante) e passam por uma cota diária em UTC, gravada em Postgres:
30 pedidos por IP (guardado só como hash) e 200 no total do app.

### Chave gratuita: o que saber

- **Limites:** o Google não publica um número fixo. Eles valem por **projeto** (não por chave), mudam por modelo e não são garantidos. Veja os seus em https://aistudio.google.com (limites ativos). O contador diário zera à meia-noite no horário do Pacífico. Ao estourar, o app mostra "Muitos pedidos à IA agora".
- **Privacidade:** nos Termos da API Gemini (versões de 2025), no plano gratuito o Google usa o conteúdo enviado para melhorar seus produtos e **revisores humanos podem ler**. Não envie roteiros confidenciais ou dados pessoais.
- **Público:** esses termos também exigem plano pago para usuários no Espaço Econômico Europeu, Suíça e Reino Unido, e proíbem apps acessíveis a menores de 18 anos. Para um lançamento público, ative o faturamento no projeto (Tier 1): isso torna o uso "pago" para fins de privacidade. Releia os termos vigentes antes de publicar.
- **Custo no plano pago:** segundo a página de preços consultada, o `gemini-3.5-flash-lite` custa cerca de US$0,30 por milhão de tokens de entrada e US$2,50 de saída (confirme na página atual). Um pedido típico fica na casa de frações de centavo.
- **Orçamentos do Google Cloud só avisam, não bloqueiam o gasto.** O freio real é a cota do próprio app (200 pedidos por dia).

## Banco de dados (obrigatório em produção)

Contas, sessões, passkeys e a cota diária ficam em um Postgres. Qualquer Postgres serve; três opções gratuitas:

| Opção | Observação |
|---|---|
| **Neon** (recomendado) | Grátis. Suspende após 5 min parado e **acorda sozinho** na próxima consulta. Em *Connect*, escolha **Pooled connection**. A URL termina em `?sslmode=require`. |
| **Supabase** | Grátis (500 MB), mas o projeto **pausa após 1 semana sem atividade** e só volta se você o retomar no painel, o que derrubaria o login. Use o **Transaction pooler** (porta 6543): a conexão direta é IPv6 e a Vercel é IPv4. Se aparecer `self-signed certificate`, acrescente `?sslmode=no-verify` (criptografa, mas não valida a identidade do servidor). |
| Qualquer outro | Use a URL de conexão `postgresql://...`. |

Cuidado com o `sslmode` (testado com o `pg` do projeto): **sem o parâmetro a conexão não é criptografada**, e `require` exige um certificado confiável.
O espaço é irrisório (contas e contadores): 500 MB sobram.

## Publicar (Vercel)

1. Suba o repositório (o `.gitignore` já protege `.env` e `node_modules`) e importe o projeto na Vercel.
2. Em *Settings > Environment Variables* cadastre (uma por vez, nome exato):
   - `DATABASE_URL`: a URL do banco (seção acima).
   - `BETTER_AUTH_SECRET`: rode `npm run gen:secret` na sua máquina e cole o resultado. Não reutilize um segredo de exemplo.
   - `BETTER_AUTH_URL`: a URL final, ex. `https://linterna.vercel.app` (sem barra no fim).
   - `GEMINI_API_KEY` e `VITE_SITE_URL` (e `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` para o Google).
3. Faça o deploy. O `npm run build` aplica as migrações de `migrations/` no banco. Depois de mudar variáveis, faça *Redeploy*.
4. Na Vercel, sem `DATABASE_URL` o login se recusa a iniciar (senão as contas seriam perdidas).
5. Atrás de um proxy que não envie `x-forwarded-for`, o limite de tentativas de login vira um balde único.

O backup JSON inclui projetos, roteiros, pastas e versões de texto. Não inclui gravações nem os ajustes do palco.

## PWA

`public/manifest.webmanifest` e `public/icons/` (gerados de `public/favicon.svg`). Não há service worker:
o app instala, mas não funciona offline.

## Testes

    npm run typecheck && npm run lint
    npm test             # unitários (IA, login, voz, cota, backup...)
    npm run test:auth    # login no navegador (app rodando + Chromium do Playwright)
    npm run test:flow    # fumaça no navegador

`npm run test:e2e` está **defasado**: vários seletores são de um layout antigo e a exclusão de roteiro entre abas não propaga.
