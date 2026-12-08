# Guia passo a passo: do zero ao app publicado

Leia na ordem. Cada passo diz **onde** fazer: 🖥️ no terminal, 🌐 num site, ✅ já feito no projeto.
Os nomes de botões dos sites mudam de tempos em tempos; se algo não estiver igual, procure o equivalente.

## O que é feito onde

| Tarefa | Terminal | Site |
|---|---|---|
| Criar a chave do Google AI Studio | | 🌐 só pelo site |
| **Guardar** a chave, gerar o segredo, validar tudo | 🖥️ `npm run setup` | |
| Criar o banco de dados (Neon) | | 🌐 só pelo site |
| Colar a URL do banco, testar e criar as tabelas | 🖥️ `npm run setup` | |
| Enviar o código ao GitHub | 🖥️ `git` | 🌐 criar o repositório |
| Cadastrar variáveis na Vercel | 🖥️ `npx vercel env add` *(não testei)* | 🌐 painel (mais simples) |
| Conferir se está tudo certo | 🖥️ `npm run doctor` | |

✅ Já feito no projeto: login (senha, digital/rosto, Google, visitante), IA com Gemini, banco e migrações, `.gitignore`
que impede o `.env` de ir ao GitHub (testado com `git` de verdade), e os comandos `setup` e `doctor`.

---

## 1. Antes de começar

Instale (se ainda não tiver): **Node.js 22.9 ou mais** (nodejs.org) e **Git** (git-scm.com).
Abra o terminal na pasta do projeto (no Windows: abra a pasta, clique na barra de endereço, digite `powershell`, Enter).

    node -v        # precisa ser v22.9 ou maior
    git --version

Contas gratuitas que você vai usar: **Google** (que você já tem), **GitHub**, **Neon** (banco) e **Vercel** (hospedagem).

## 2. Rodar no seu computador

🖥️

    npm ci
    npm run setup
    npm run dev

O `npm run setup` é um assistente. Ele:

1. gera sozinho o segredo do login;
2. pede a **chave do Google AI Studio** (veja abaixo), confere com o Google se ela funciona e se o modelo existe;
3. pergunta o banco: **aperte Enter** para usar o banco local por enquanto;
4. grava tudo no arquivo `.env`. O que você digita aparece como `*`, e nada é impresso por inteiro.

🌐 **Criar a chave** (só pelo site): abra https://aistudio.google.com/apikey, entre com sua conta Google,
*Create API key*, escolha ou crie um projeto e copie a chave (começa com `AIza`). É grátis e não pede cartão.

Depois abra **http://localhost:8080** (use `localhost`, não `127.0.0.1`: a digital/rosto exige o mesmo endereço).
Teste: *Entrar como visitante*, depois *Criar conta*, depois a aba **IA Studio** → *Fala natural*.

Se a IA responder "não está disponível", rode `npm run doctor`: ele diz o motivo.

## 3. Criar o banco de dados (Neon)

Você precisa de um banco para publicar. Ele guarda contas, sessões, digitais/rostos e a cota diária.

🌐 https://neon.com → criar conta → *Create project* (nome `linterna`, região mais perto de você) →
no painel clique em **Connect**, marque **Pooled connection** e **copie a URL** (começa com `postgresql://` e termina com `?sslmode=require`).

🖥️ Rode `npm run setup` de novo, **aperte Enter** nos itens que já estão certos e **cole a URL** quando pedir o banco.
O assistente testa a conexão, avisa se algo estiver errado (senha, certificado, tipo de conexão) e **cria as tabelas**.

> Supabase também funciona, mas o plano gratuito **pausa após 1 semana sem uso** e o login ficaria fora do ar.
> Se usar: escolha o **Transaction pooler** (porta 6543), nunca a "Direct connection".

## 4. Login com Google (opcional)

Sem isto o botão do Google simplesmente não aparece. Se quiser:

🌐 https://console.cloud.google.com → criar projeto → **APIs e serviços > Tela de consentimento OAuth** (preencha o básico) →
**Credenciais > Criar credenciais > ID do cliente OAuth > Aplicativo da Web**. Em *URIs de redirecionamento autorizados* coloque:

    http://localhost:8080/api/auth/callback/google
    https://SEU-ENDERECO.vercel.app/api/auth/callback/google      (depois do passo 6)

🖥️ `npm run setup` e responda **s** em "Configurar o login com Google".

## 5. Enviar o código ao GitHub

🌐 Em https://github.com/new crie um repositório **privado** chamado `linterna` (não marque README).

🖥️ Na pasta do projeto:

    git init
    git add -A
    git status

Confira que **`.env` NÃO aparece** na lista (se aparecer, pare e me avise). Então:

    git commit -m "Linterna"
    git branch -M main
    git remote add origin https://github.com/SEU-USUARIO/linterna.git
    git push -u origin main

Na primeira vez o Windows abre o navegador para você entrar no GitHub.

## 6. Publicar na Vercel

🌐 https://vercel.com → entrar com o GitHub → **Add New > Project** → importar `linterna`.
Antes de clicar em *Deploy*, abra **Environment Variables** e cadastre, **uma por vez, com o nome exato**:

| Nome | Valor |
|---|---|
| `DATABASE_URL` | a URL do Neon (a mesma do passo 3) |
| `BETTER_AUTH_SECRET` | rode `npm run gen:secret` e cole o resultado. **Não** use o do seu `.env` local |
| `BETTER_AUTH_URL` | `https://NOME-DO-PROJETO.vercel.app` (sem barra no fim) |
| `GEMINI_API_KEY` | a chave do passo 2 (marque *Sensitive*) |
| `VITE_SITE_URL` | o mesmo endereço do `BETTER_AUTH_URL` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | só se fez o passo 4 |

Clique em **Deploy**. O build cria as tabelas sozinho. Quando terminar, abra o endereço.

🖥️ *Alternativa pelo terminal (não testei, porque não tenho acesso à sua conta):*

    npx vercel login
    npx vercel link
    npx vercel env add GEMINI_API_KEY production     # ele pergunta o valor
    npx vercel deploy --prod

> Variáveis só valem em um **novo deploy**: depois de mudar qualquer uma, clique em *Redeploy* (aba Deployments).

## 7. Depois do primeiro deploy

1. **Confira o endereço real** (Settings > Domains). Se for diferente do que você usou em `BETTER_AUTH_URL`/`VITE_SITE_URL`, corrija e faça *Redeploy*.
2. Se fez o passo 4, adicione `https://SEU-ENDERECO/api/auth/callback/google` nos redirecionamentos do Google.
3. **Teste no celular**: entrar como visitante, criar conta, IA Studio, e em **Ajustes > Conta > Ativar digital ou rosto**
   (em `https`, a biometria funciona). Depois saia e entre só com a digital/rosto.
4. Rode `npm run doctor` no seu computador com as mesmas variáveis para conferir o checklist.

## 8. Comandos que você pode usar no terminal

| Comando | Para quê |
|---|---|
| `npm ci` | instalar as dependências |
| `npm run setup` | assistente: grava o `.env` e valida chave e banco |
| `npm run doctor` | diagnóstico: o que está certo e o que falta |
| `npm run gen:secret` | gerar um segredo novo |
| `npm run dev` | rodar no seu computador (http://localhost:8080) |
| `npm run db:migrate` | criar/atualizar as tabelas do banco da `DATABASE_URL` |
| `npm test` | testes unitários |
| `npm run typecheck` e `npm run lint` | conferir o código |
| `npm run build` | gerar a versão de produção |
| `npm run test:auth` | testar o login no navegador (com o app rodando) |

## 9. Se der problema

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| IA: "não está disponível" | `GEMINI_API_KEY` ausente ou inválida | `npm run doctor`; na Vercel, cadastre e faça *Redeploy* |
| IA: "Muitos pedidos à IA agora" | limite do plano gratuito do Google, ou cota do app (30 por IP, 200 por dia) | espere; veja seus limites em aistudio.google.com |
| Login não abre na Vercel | falta `DATABASE_URL` (o app recusa de propósito) | cadastre e faça *Redeploy* |
| `self-signed certificate` | certificado do banco não confiável (comum no Supabase) | acrescente `?sslmode=no-verify` na URL |
| Erro de rede com Supabase | usou a conexão **direta** (IPv6) | use o **Transaction pooler** (porta 6543) |
| Build falha na migração | URL "pooled" pode não gostar de migração | use a URL **direta** do Neon só para esse deploy |
| Digital/rosto não aparece | navegador sem biometria, ou `127.0.0.1`, ou sem `https` | use `localhost` ou o endereço `https` |
| Contas somem ao reiniciar o `npm run dev` | banco local em memória | `npm run setup` (ativa o banco em disco) |
| Login falha em "preview deployments" | o login vale só para o endereço configurado | teste no endereço principal |
| Supabase parou de responder | projeto pausado por inatividade | retome no painel do Supabase (ou use o Neon) |

## 10. Segurança

- **Nunca** envie chaves por e-mail, chat ou GitHub. Elas ficam só no `.env` (seu computador) e na Vercel.
- Se uma chave vazar: apague-a em aistudio.google.com/apikey e crie outra. Para o segredo do login, gere outro com
  `npm run gen:secret` (isso desconecta todos os usuários).
- Plano gratuito do Gemini: o Google pode usar e revisar o texto enviado, e há restrições para usuários da Europa e menores
  de 18 anos. Para um lançamento público, ative o faturamento no projeto do Google (veja o README).
- Orçamentos do Google Cloud **só avisam**; o freio real é a cota do app (200 pedidos por dia).
