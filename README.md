# Allemande Fighter 🥊🎸

Jogo de luta retrô com os professores da escola de música.
Ele roda no navegador (PC e celular), é escrito em TypeScript e não usa engine: o código fica pequeno e fácil de entender.

## Começando

Você precisa do [Node.js](https://nodejs.org) 22.18 ou mais novo.

```bash
npm install      # só na primeira vez
npm run dev      # abre o jogo em http://localhost:5173
```

| Comando | O que faz |
|---|---|
| `npm run dev` | Roda o jogo localmente e recarrega sozinho quando você salva um arquivo |
| `npm test` | Roda os testes (regras da luta + conferência dos JSON e imagens) |
| `npm run typecheck` | Confere os tipos do TypeScript |
| `npm run check` | Os dois acima juntos. **Rode antes de cada commit** |
| `npm run build` | Gera a versão final em `dist/` |

> Abrir o `index.html` direto (dando dois cliques) não funciona, porque o navegador bloqueia o carregamento dos JSON. Use sempre `npm run dev`.

## Controles

São seis botões, como nos fliperamas clássicos: **soco e chute, cada um fraco, médio e forte**. O fraco é rápido e tira pouco; o forte demora para sair, alcança mais longe e tira muito (e deixa você aberto se errar).

| | Jogador 1 | Jogador 2 |
|---|---|---|
| Mover / pular | W A S D | Setas |
| Soco fraco · médio · forte | R · T · Y | 4 · 5 · 6 do teclado numérico (ou I · O · P) |
| Chute fraco · médio · forte | F · G · H | 1 · 2 · 3 do teclado numérico (ou K · L · Ç) |
| Especial | ↓ ↘ → + soco | ↓ ↘ → + soco |
| Defender | Segurar para trás | Segurar para trás |

O especial sai mais devagar com soco fraco e mais rápido com soco forte. Se apertar dois golpes juntos, vale o mais forte.

**Opções:** na tela de título, escolha **OPÇÕES** para ligar/desligar o filtro de TV antiga (CRT) e acertar o volume da música e dos efeitos. A tecla **C** também liga e desliga o filtro. Tudo fica salvo no navegador.

**Controle de videogame (gamepad):** X · Y · RB = socos fraco · médio · forte; A · B · RT = chutes fraco · médio · forte; START começa.

**Celular:** aparecem botões na tela: os 3 socos em cima, os 3 chutes embaixo e o **ESP**, que solta o especial direto (fazer ↓ ↘ → no toque é difícil).

---

## ➕ Adicionar um professor

1. Copie a pasta `public/fighters/_modelo` e renomeie a cópia (ex.: `public/fighters/prof-ana`).
   Use só letras minúsculas, números e hífen.
2. Edite o `fighter.json` da pasta nova (veja os campos abaixo).
3. Coloque o nome da pasta em `public/fighters/index.json`:
   ```json
   ["chamy", "tio-gui", "prof-ana"]
   ```
4. Coloque as imagens na pasta (opcional: sem imagens, o jogo desenha um boneco provisório com as cores do JSON).
5. Rode `npm test`: se algo estiver errado, o teste explica o quê.

### Imagens-chave

Todas são **opcionais**. Se faltar alguma, o jogo usa a `idle.png` no lugar (e deita ela no K.O., por exemplo).

| Arquivo | Quando aparece |
|---|---|
| `idle.png` | Parado, em guarda. **É a mais importante** |
| `walk.png` | Andando |
| `jump.png` | Pulando |
| `punch.png` | Socando |
| `kick.png` | Chutando |
| `lp.png` … `hk.png` | Opcional: uma imagem para cada golpe (soco fraco `lp`, médio `mp`, forte `hp`; chute fraco `lk`, médio `mk`, forte `hk`). Sem elas, usa `punch.png` / `kick.png` |
| `special.png` | Soltando o especial |
| `hit.png` | Apanhando |
| `block.png` | Defendendo |
| `ko.png` | Derrotado (deitado no chão) |
| `win.png` | Comemorando a vitória |
| `portrait.png` | Retrato na tela de seleção (quadrado, só o rosto) |
| `art.png` | Arte de corpo inteiro na tela de seleção (fundo transparente, alta resolução). Sem ela, aparece o sprite. Com `"hudFace": { "x": 352, "y": 13, "size": 180 }` no fighter.json (o quadrado do rosto no art.png, em pixels), o retrato do alto da tela na luta também usa esta arte, e o cabelo e os ombros saem da moldura sem corte |
| `projectile.png` | O "tiro" do especial (sem ela, aparece uma nota musical ♪) |

**Regras para as imagens ficarem alinhadas:**

- Todas as poses com **o mesmo tamanho de arquivo** (ex.: 256×256).
- **Fundo transparente** (PNG).
- O professor **virado para a direita**. O jogo espelha sozinho quando ele vira.
- **Pés encostados na borda de baixo**, centralizado na horizontal.
- A altura na tela é controlada por `spriteHeight` no JSON.
- Se as imagens forem pixel art, deixe `"pixelArt": true` em `public/game.json`. Se forem desenhos lisos, use `false`.
- A música do menu (título e seleção) é o `"music"` de `public/game.json`, com o caminho a partir de `public/` (ex.: `"menu-music.mp3"`).

**Dica para gerar com IA:** gere primeiro a `idle.png` a partir da foto. Depois, para cada pose, use essa imagem como referência e peça a mesma pessoa, com a mesma roupa e o mesmo estilo, só trocando a pose. Exemplo de pedido: *"pixel art estilo jogo de luta 16-bit, corpo inteiro, virado para a direita, fundo transparente, dando um soco"*. Gere tudo no mesmo tamanho.

### Folha de sprites (animação com vários quadros)

Em vez de uma imagem por pose, você pode usar **uma imagem só com todas as poses em grade**, a `sheet.png`. Assim dá para animar: andar com 4 passos, preparo e soco, etc.

```
┌────────┬────────┬────────┬────────┐
│ 0 idle │ 1 walk │ 2 walk │ 3 walk │   os quadros são numerados da esquerda
├────────┼────────┼────────┼────────┤   para a direita, de cima para baixo,
│4 block │   5    │   6    │   7    │   começando no 0
├────────┼────────┼────────┼────────┤
│8 punch │ 9 kick │10 jump │11 spec.│
├────────┼────────┼────────┼────────┤
│ 12     │ 13 hit │ 14 ko  │ 15 win │
└────────┴────────┴────────┴────────┘
```

No `fighter.json`, diga a grade e qual quadro é cada pose:

```json
"spriteHeight": 130,
"sheet": {
  "cols": 4,
  "rows": 4,
  "fps": 8,
  "feet": 10,
  "frames": {
    "idle": 0,
    "walk": [1, 2, 3, 2],
    "block": 4,
    "punch": [7, 8],
    "kick": 9,
    "jump": 10,
    "special": 11,
    "hit": 13,
    "ko": 14,
    "win": 15
  }
}
```

| Campo | O que é |
|---|---|
| `cols` / `rows` | Colunas e linhas da grade. O tamanho de cada quadro é calculado sozinho (ex.: 1024×1024 em 4×4 = quadros de 256) |
| `frames` | O quadro de cada pose. Um número deixa a pose parada; uma lista anima |
| `fps` | Velocidade da animação, em quadros por segundo (padrão 8) |
| `feet` | Quantos pixels da imagem sobram entre os pés e a borda de baixo do quadro (padrão 0). Aumente se o professor estiver "afundando" no chão |
| `spriteHeight` | Com folha de sprites, é a altura do **quadro inteiro** na tela (não só do corpo) |

- `idle` e `walk` repetem sem parar. As outras poses tocam uma vez e ficam no último quadro.
- Em `punch`, `kick` e `special`, **o último quadro da lista é o do golpe acertando**; os anteriores são o preparo.
- Cada um dos seis golpes pode ter os seus quadros: `lp`, `mp`, `hp` (soco fraco, médio, forte) e `lk`, `mk`, `hk` (chute). O que não estiver em `frames` usa os de `punch` ou `kick`. Ex.: `"hp": [12, 13, 14]`.
- Pose que não estiver em `frames` usa o quadro do `idle`.
- As regras de alinhamento são as mesmas de cima: virado para a direita, fundo transparente, pés na mesma altura em todos os quadros.
- O `npm test` avisa se a imagem não dividir certinho na grade ou se um número de quadro não existir.

**Com IA:** peça a folha inteira de uma vez, por exemplo *"sprite sheet pixel art 16-bit de jogo de luta, grade 4×4 de quadros iguais, a mesma pessoa em todos, corpo inteiro, virado para a direita, fundo transparente. Linha 1: em guarda, andando (3 passos). Linha 2: defendendo... "*. Depois confira os números dos quadros e ajuste o `frames`.

**Folha torta?** Folhas feitas por IA quase nunca saem com a grade exata: as células têm tamanhos quebrados, os pés ficam em alturas diferentes e efeitos invadem a célula do lado. O script abaixo separa cada figura, monta uma grade certinha e põe os pés na base de cada célula (precisa só do Pillow: `pip install pillow`):

```bash
python3 tools/repack_sheet.py ~/Downloads/folha.png public/fighters/<id>/sheet.png --cols 4 --rows 5 --jump 7
```

`--jump` é o número do quadro de pulo, que fica no ar. No fim ele mostra quanto da célula a pose parada ocupa; use isso para ajustar o `spriteHeight` até o lutador ficar do tamanho certo.

### Campos do `fighter.json`

Só `name` é obrigatório. Todo o resto tem valor padrão (veja `src/core/config.ts`).

| Campo | O que é |
|---|---|
| `name` | Nome que aparece no jogo |
| `instrument` | Aparece embaixo do nome na seleção |
| `heightCm` | Altura real da pessoa em cm. O jogo calcula sozinho o tamanho na tela e o corpo para colisão, medindo o desenho (substitui `spriteHeight`) |
| `build` | Porte físico: `"slim"`, `"normal"` ou `"big"` (muda a largura do corpo para colisão) |
| `height` / `width` | Tamanho do corpo para colisão, em pixels de jogo (padrão 80 × 28). Se informar, vale mais que `heightCm` e `build` |
| `spriteHeight` | Altura com que as imagens aparecem na tela (use `heightCm` no lugar) |
| `sheet` | Opcional: folha de sprites com animação (veja acima) |
| `colors` | Cores do boneco provisório (`skin`, `hair`, `shirt`, `pants`) |
| `stats.hp` | Vida (padrão 100) |
| `stats.speed` | Velocidade andando (padrão 2) |
| `stats.jump` | Força do pulo (padrão 7) |
| `attacks` | Os seis golpes: `lp`, `mp`, `hp`, `lk`, `mk`, `hk` (veja abaixo) |
| `special` | Nome, dano, velocidade, recarga, símbolo e cor do especial. `size` é o tamanho do projétil na tela (padrão 28; a área que acerta cresce junto) |
| `quotes.win` | Frase de vitória |
| `sounds` | Sons do professor (veja abaixo) |

**Golpes** (contados em quadros; o jogo roda a 60 quadros por segundo):

- `startup`: quadros até o golpe começar a valer. Quanto menor, mais rápido.
- `active`: quadros em que o golpe pode acertar.
- `recovery`: quadros parado depois do golpe. Quanto maior, mais arriscado.
- `damage`: dano.
- `reach`: alcance, a partir do centro do corpo.
- `y` / `h`: altura onde o golpe acerta (a partir do pé) e o tamanho dessa área.
- `push`: o quanto o golpe empurra o adversário.

Para equilibrar: golpe forte deve ser lento (`startup` e `recovery` maiores).

Só precisa informar o que quiser mudar; o resto vem do padrão. **Atalho:** informe só `"punch"` e `"kick"` (o formato antigo) e eles viram o soco e o chute **médios**; o jogo calcula sozinho as versões fraca (mais rápida, tira menos, alcança menos) e forte (mais lenta, tira mais, alcança mais):

```json
"attacks": {
  "punch": { "damage": 8 },
  "kick": { "damage": 10, "reach": 46 },
  "hk": { "damage": 18 }
}
```

### Sons e vozes

Grave cada som em `.ogg` ou `.mp3` dentro de `sounds/` e aponte no JSON:

```json
"sounds": {
  "attack": "sounds/hah.ogg",
  "special": "sounds/onda-sonora.ogg",
  "hit": "sounds/ai.ogg",
  "ko": "sounds/nao.ogg",
  "win": "sounds/vitoria.ogg",
  "select": "sounds/nome.ogg"
}
```

Sem som configurado, o jogo toca um bipe retrô. O teste avisa se um arquivo listado não existir.

---

## 🏟️ Adicionar um cenário

1. Crie `public/stages/nome-do-cenario/` com um `stage.json`:
   ```json
   { "name": "Auditório", "floor": 240, "width": 640, "music": "music.ogg" }
   ```
2. Coloque `background.png` ou `background.jpg` e a música.
3. Acrescente o nome da pasta em `public/stages/index.json`.

### A câmera e o fundo

Como nos jogos de luta de fliperama, o cenário é **mais largo que a tela**. A câmera segue o ponto entre os dois professores e o fundo rola para a esquerda e para a direita. A tela mostra sempre 480×270; a borda da tela funciona como parede (os dois nunca ficam mais longe que uma tela).

| Campo | O que é | Padrão |
|---|---|---|
| `width` | largura do cenário inteiro, em pixels de jogo (de 480 a 1440). 480 = câmera parada | 640 |
| `floor` | altura do chão na tela (de 100 a 270). Ajuste até os pés ficarem em cima do chão desenhado | 240 |

### Especificação do `background.png`

| | Tamanho 1× | Tamanho 2× (recomendado, mais nítido) |
|---|---|---|
| **Altura** | 270 px | 540 px |
| **Largura** | igual a `width` → **640 px** | 2 × `width` → **1280 px** |
| **Proporção** | `width` : 270 (640:270 ≈ 2,37:1) | igual |

- Formato: PNG (de preferência) ou JPG. Pixel art fica melhor em PNG.
- A imagem ocupa a altura da tela inteira e rola na largura. Se ela tiver **exatamente** a proporção acima, o chão anda junto com os lutadores (1 para 1). Uma imagem mais estreita também funciona, mas o chão vai "escorregar" debaixo dos pés.
- Só aparecem 480 de cada 640 pixels de largura por vez (75%). O que estiver no **centro** aparece mais: coloque ali o que for mais importante (letreiro, bateria…). As pontas (80 px de cada lado, no 1×) só aparecem quando a luta vai para o canto.
- **Faixa de cima** (0–48 px no 1×, 0–96 no 2×): é onde ficam as barras de vida. Deixe escura e sem detalhes importantes.
- **Chão**: a linha onde os pés pisam fica em `floor` (240 no 1×, 480 no 2×). Do horizonte (uns 30 px acima disso) até embaixo, deixe o chão livre, sem objetos na frente.
- Sem personagens e sem texto pequeno (fica ilegível na tela).
- Cores um pouco mais escuras e menos saturadas que os lutadores, para eles se destacarem.

Pedido de exemplo para gerar com IA: *"cenário de jogo de luta 16-bit pixel art, palco de uma escola de música, amplificadores, bateria, luzes coloridas, chão de madeira, sem personagens, vista lateral, panorama largo 1280×540, parte de cima escura"*.

Sem `background.png`/`.jpg`, o jogo desenha uma sala de ensaio (parede de tijolo, amplificadores, bateria e holofotes) usando as cores de `colors`, com o nome do cenário num letreiro neon. Nela a parede anda mais devagar que o chão, dando profundidade.

**Músicas 16-bit:** um caminho que funciona bem é converter a música da banda em MIDI e tocar num tracker com som de Mega Drive/Super Nintendo, como o [Furnace](https://github.com/tildearrow/furnace), e então exportar em `.ogg`. Lembre de pedir autorização de cada banda.

---

## 🌐 Publicar no GitHub Pages

1. Crie o repositório no GitHub e envie o projeto (`git push`).
2. No GitHub, vá em **Settings → Pages → Build and deployment → Source** e escolha **GitHub Actions**.
3. A cada push na `main`, o GitHub roda os testes e, se passarem, publica o jogo em
   `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.

Pull requests também rodam os testes, mas não publicam.
Depois do primeiro `npm install`, commite o `package-lock.json` e troque `npm install` por `npm ci` em `.github/workflows/deploy.yml`.

---

## 🗂️ Como o código está organizado

```
public/                 ← conteúdo (é aqui que você mexe no dia a dia)
  game.json             ← título e subtítulo do jogo
  fighters/             ← uma pasta por professor + index.json
  stages/               ← uma pasta por cenário + index.json
src/
  core/                 ← regras do jogo, sem navegador (por isso dá para testar)
    match.ts            ← rounds, tempo, acertos, defesa, projéteis
    fighter.ts          ← estados e movimentos de um lutador
    ai.ts               ← a CPU
    motion.ts           ← comandos como ↓ ↘ →
    animation.ts        ← qual quadro da folha de sprites mostrar
    config.ts           ← constantes e valores padrão
  content/              ← carrega e valida os JSON
  engine/               ← teclado/toque, som e desenho no canvas
    sfx.ts              ← efeitos sonoros sintetizados (vinhetas e "novo desafiante")
    logo.ts             ← o emblema Allemande Fighter (desenhado em vetor, a partir do brasão da escola)
  scenes/               ← telas: ficha, vinheta FABCOM, abertura, escolha, luta
  main.ts               ← liga tudo
tests/                  ← testes (node --test)
```

A regra principal: **`src/core` não conhece o navegador.** A luta avisa o que aconteceu ("acertou", "K.O.") através de eventos, e é a tela de luta (`scenes/fight.ts`) que toca o som e desenha a faísca. Assim as regras são testadas sem abrir o jogo.

### Ideias para depois

- Golpe agachado
- Um especial diferente para cada professor (avanço, agarrão, etc.), além do projétil
- Modo história com sequência de lutas
