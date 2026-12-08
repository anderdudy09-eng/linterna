export type ScriptTemplate = {
  id: string;
  name: string;
  title: string;
  folder: string;
  text: string;
};

export const SCRIPT_TEMPLATES: ScriptTemplate[] = [
  {
    id: "youtube",
    name: "YouTube",
    title: "Vídeo para YouTube",
    folder: "Modelos",
    text: `## Gancho

Se você grava olhando para baixo, o espectador sente isso nos três primeiros segundos.

[[olhe para a lente]]

## Desenvolvimento

Diga o problema em uma frase. Mostre o que muda quando a fala fica natural.

[pausa 1]

Uma ideia por linha. Sem ler parágrafo.

## Fecho

Se isso resolve o seu caso, o próximo passo está na descrição. Até o próximo vídeo.
`,
  },
  {
    id: "tiktok",
    name: "TikTok",
    title: "Vídeo curto",
    folder: "Modelos",
    text: `## Gancho

Para. Isso aqui cabe em menos de trinta segundos.

## Um ponto

Escolha uma ideia só. Fale como se estivesse respondendo alguém na mesa.

[pausa 0.8]

## Corte

Se quiser a versão longa, está no perfil.
`,
  },
  {
    id: "reels",
    name: "Reels",
    title: "Reels ou stories",
    folder: "Modelos",
    text: `## Abertura

Uma frase. Um assunto. Nada de introdução.

[[sorria antes de falar]]

## Meio

O que a pessoa ganha se ficar até o fim.

[pausa 1]

## Saída

Salva se for usar depois.
`,
  },
  {
    id: "fala",
    name: "Apresentação",
    title: "Fala presencial",
    folder: "Modelos",
    text: `## Chegada

Bom dia. Em poucos minutos, uma decisão fica mais clara.

[[pausa, olhe a sala]]

[pausa 1.5]

## Argumento

Primeiro o fato. Depois a consequência. Só então o que você pede.

[pausa 1]

## Pedido

O que eu preciso de vocês hoje é isto. Obrigado.
`,
  },
  {
    id: "produto",
    name: "Produto",
    title: "Apresentar um produto",
    folder: "Modelos",
    text: `## Problema

Quem grava conteúdo perde tempo no texto, não na câmera.

## O que é

A Linterna segura o roteiro, a voz e o take no mesmo aparelho.

[pausa 1]

[[mostre o telefone]]

## Prova

Importe o texto, leia no ritmo da sua voz e saia com a legenda.

## Convite

Abra um roteiro e grave o primeiro take hoje.
`,
  },
];
