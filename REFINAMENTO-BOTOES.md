# Refinamento do sistema de botões — Linterna

## Como rodar
    npm ci
    npm run dev        # http://localhost:8080
    npm run build

## Sistema (src/styles.css)
Variantes: `btn-primary`, `btn-secondary`, `btn-ghost`, `btn-destructive`.
Tamanhos: padrão 36px, `btn-sm` 32px, `btn-icon` quadrado. Raio 9px, ícone 16px.
Estados: hover/active/disabled, foco (`:focus-visible`), loading (`aria-busy="true"`, sem mudar a largura).
Selecionado: `aria-pressed`, `aria-current` ou `aria-expanded` (âmbar translúcido; o amarelo cheio é só do primary).
Toque: em `pointer: coarse` a área clicável sobe para 44px (visual continua compacto).
Tema "Papel" do Palco: `--btn-ghost-fg` e `--color-focus` locais (contraste).

## Renomeação
btn-ghost→btn-secondary · btn-quiet→btn-ghost · btn-danger→btn-destructive

## Contratos do e2e preservados
Seletor de modo do Palco continua role=button (usa aria-current, NÃO aria-pressed);
ordem de button[aria-pressed] no Palco: Centralizar, Espelhar horizontal, Espelhar vertical.

## Pendências conhecidas
- Fechar aba no touch: ~41px de altura (barra de abas recorta a área estendida).
- scripts/linterna-e2e.mjs já falhava antes (clica antes da hidratação do store).
- 10 testes de `npm test` já falhavam antes (OG/PWA, migração; fumaça só sem Chromium).

## Tela de gravar — controles flutuantes e "Voltar ao começo"
- "Ocultar/Mostrar painel", "Pausar/Continuar" e "Gravar/Parar" ficam numa barra flutuante
  (`role="toolbar"`) presa na base da tela: não rolam com o painel e não são cortados em janela baixa.
  O rodapé reserva espaço para o painel não ficar escondido atrás dela.
- Com a gravação PAUSADA aparece "Voltar ao começo" (ícone sozinho no celular). Descarta o take em
  andamento (não salva, não baixa, apaga os pedaços de recuperação), zera tempo/roteiro/voz e deixa
  pronto para gravar. Pede confirmação (1º toque "Descartar?", 2º confirma; expira em 4s; "Continuar" cancela).

## Remoção completa da Grok (para publicar em qualquer hospedagem)
Removido: login/gate (`src/lib/auth`, `app-data`, better-auth/jose/kysely), plugin e middleware PWA/OG da Grok,
script remoto `grok.com/.../extensions.js`, ponte e reescrita de rota do preview, `.grok/`, `AGENTS.md` antigo,
`startup.sh` e os scripts/testes de sandbox (preview, brand-check, write-atomic, with-app-env, browser-smoke/guard).
Substituído por: PWA estático próprio (`public/manifest.webmanifest`, `public/icons/`), meta tags em `__root.tsx`,
`.gitignore`, `.env.example`, README e `AGENTS.md` da Linterna.
IA: xAI (Grok) -> Gemini (Google AI Studio), em `src/lib/linterna/ai-gemini.ts` (9 testes sem rede).
Login: Better Auth (senha, passkey/digital-rosto, Google, visitante) em `src/lib/auth/`; migração `migrations/0003_auth.sql`;
tela `auth-screen.tsx`; conta em Ajustes; IA e importação exigem sessão. Teste: `npm run test:auth` (34 verificações).
