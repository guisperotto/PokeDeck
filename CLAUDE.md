# PokeDeck — contexto do projeto

Documento de handoff. Lido automaticamente pelo Claude Code quando está na raiz do projeto.
Escrito em 02/12/2026.

---

## 1. O que é

App de desktop em **Electron** que roda **até 4 contas do pokeidle.io ao mesmo tempo numa
única janela**, cada uma com sessão isolada. Substitui manter 4 janelas de navegador abertas.
Projeto de fã, **não oficial**, sem ligação com o PokeIdle, Nintendo, Game Freak ou The
Pokémon Company.

O jogo (`https://pokeidle.io/app`) permite 4 contas por jogador; o app só organiza essas
sessões. **Não automatiza jogabilidade** — não clica, não compra, não escolhe hunt. Essa
linha foi decidida de propósito e deve ser mantida: pedidos de auto-clique/auto-compra não
entram aqui.

Usuário: **Windows**, usa **Firefox** (não tem Chrome), roda o app pelo `npm start`. Prefere
instruções passo a passo explícitas, em português.

---

## 2. Stack e execução

- Electron `^33`, electron-builder `^25` (só devDependencies; **zero dependências de runtime**).
- Node 18+.
- `npm install` → `npm start`.
- Empacotar: `npm run dist:win` (gera `dist/PokeDeck Setup 1.0.0.exe` e o portátil
  `dist/PokeDeck 1.0.0.exe`). Avisos conhecidos: SmartScreen (app não assinado) e o erro
  `Cannot create symbolic link ... libcrypto.dylib`, do electron-builder extraindo arquivos
  de macOS sem Modo de Desenvolvedor. Contorno já usado (não precisa de admin): baixar
  `winCodeSign-2.6.0.7z` e extrair à mão em
  `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0` com o `7za.exe` de
  `node_modules/7zip-bin`, sem a flag `-snld`. Ele reclama dos 2 symlinks e segue; o
  electron-builder acha a pasta pronta e pula a extração. Receita completa no README.
- Variáveis de ambiente úteis:
  - `POKEDECK_URL` — troca a URL do jogo (serve para testar com página local).
  - `POKEDECK_DEBUG=1` — imprime no terminal os `console.*` de cada webview, mortes de
    processo e o resultado do carregamento de extensões.
- Teste em Linux headless: `xvfb-run -a -s "-screen 0 1440x900x24" ./node_modules/electron/dist/electron --no-sandbox .`
  e screenshot com `import -window root`.
- Teste no Windows (como foi feito o do item 12): rodar
  `.\node_modules\electron\dist\electron.exe . --user-data-dir=<pasta temp>` com um
  `deck.json` montado na mão dentro dessa pasta — isola o teste da config e das sessões
  reais do usuário. **Screenshot: não capturar a tela**; o `CopyFromScreen` do Windows pega
  a janela que estiver na frente (e `SetForegroundWindow` não funciona a partir de um
  processo em segundo plano). O jeito certo é um bloco temporário no `main.js` que chama
  `mainWindow.webContents.capturePage()` e grava o PNG — fotografa só o conteúdo do app,
  mesmo com a janela atrás de outra. Apagar o bloco depois.

---

## 3. Arquivos

| Arquivo | Papel |
|---|---|
| `main.js` (444 l.) | Processo principal: janela, partições, config, atalhos globais, extensões, diagnóstico, janela destacada |
| `preload.js` (20 l.) | Ponte `contextBridge` → `window.deck.*` |
| `zipx.js` (83 l.) | Descompactador de zip próprio (sem dependência); entende `.xpi`, `.zip` e `.crx` (CRX2 e CRX3) |
| `src/index.html` (138 l.) | Interface do deck |
| `src/renderer.js` (976 l.) | Layout, viewport virtual, abas, zoom, som, menu de contexto, painel do guia, diagnóstico, extensões |
| `src/style.css` (425 l.) | Tema escuro |
| `src/view.html` / `src/view.js` | Janela de uma conta só (botão "janela própria") |

Config e dados do usuário: `%APPDATA%\pokedeck` (Windows), `~/.config/pokedeck` (Linux).
Dentro: `deck.json` (config), `Partitions/` (sessões), `extensoes/` (extensões
descompactadas), `diagnostico.json` (quando gerado).

---

## 4. Decisões técnicas e armadilhas já pagas

Cada item abaixo custou um bug. **Não desfazer sem entender o motivo.**

1. **Sessões isoladas** — cada conta usa `partition="persist:contaN"` (N = 1..4). É isso que
   permite 4 logins simultâneos. O guia lateral usa `persist:guia`, separado das contas.

2. **Anti-throttling é essencial** — jogo idle: se o Chromium congelar a aba de trás, a conta
   para de render. Por isso, em `main.js`: `disable-background-timer-throttling`,
   `disable-renderer-backgrounding`, `disable-backgrounding-occluded-windows`,
   `disable-features=IntensiveWakeUpThrottling,CalculateNativeWinOcclusion`, mais
   `backgroundThrottling: false` na janela e em `will-attach-webview`.

3. **Nunca mover um `<webview>` no DOM.** Reparentar destrói e recria o guest (recarrega a
   conta). Os 4 cards são criados uma vez e **só mudam de classe e de `grid-area`**; o
   layout é calculado em `applyLayout()` com linhas/colunas explícitas.

4. **Esconder conta sem matar o render** — no modo foco com miniaturas desligadas, as contas
   escondidas recebem a classe `.offscreen`: `position:absolute; left:-20000px;` em
   **tamanho cheio (1280×800)**. Nunca `display:none`, que zera o viewport e pode parar o
   `requestAnimationFrame` do jogo.

5. **CSP** (`src/index.html` e `src/view.html`):
   - `style-src 'self' 'unsafe-inline'` — sem isso, mexer em `el.style.gridArea` pelo CSSOM é
     bloqueado e o layout não monta.
   - `frame-src * blob: data:` — com `frame-src https:` o jogo dava `ERR_BLOCKED_BY_CSP` após
     o login (retorno de OAuth, `about:blank`, `blob:`).

6. **`did-fail-load` só interessa quando `isMainFrame`** — o jogo carrega um pixel do
   Facebook que é bloqueado pelo CSP do próprio pokeidle.io; sem esse filtro, o aviso de erro
   cobria o jogo inteiro. Há também `did-finish-load → hideVeil` como rede de segurança.

7. **Popups ficam dentro do app** — `allowpopups` ligado e `setWindowOpenHandler` devolvendo
   `allow`. O login com Google/Discord abre em popup; se fosse para o navegador externo, a
   sessão seria outra e o login falharia.

8. **Atalhos com o foco dentro do jogo** — teclas digitadas no guest não sobem para o host.
   Solução: `before-input-event` em cada webview no processo principal + mapa
   `guestOwner` (webContentsId do guest → webContents do host), alimentado por
   `window.deck.registerGuest(wv.getWebContentsId())` no `dom-ready`. O combo é parseado em
   `parseShortcut()` (main) e `comboFromEvent()` (renderer) — **manter os dois em sincronia**.

9. **Janela própria (detach)** — ao destacar, o webview da grade é destruído antes de abrir a
   janela nova. Evita dois webContents vivos na mesma partição, que pode derrubar a sessão no
   jogo. Ao fechar a janela, o main manda `slot:reattach` e o card volta.

10. **Extensões** — `session.fromPartition('persist:contaN').loadExtension(dir)` é chamado
    para as 4 partições **antes** de criar a janela (`await carregarExtensoes()`), senão os
    content scripts não pegam no primeiro load. Testado: content script injeta normalmente
    dentro de cada quadrante, de forma independente. `acharManifest()` aceita um nível extra
    de pasta (descompactadores costumam criar um).

11. **`zipx.js`** — escrito à mão para não acrescentar dependência e para o usuário não
    precisar de 7-Zip. Lê o diretório central do zip, `inflateRawSync` para método 8, bloqueia
    path traversal. Testado com zip real, CRX3 sintético e arquivo inválido.

12. **Viewport virtual ("tamanho original", `Ctrl+L`, `cfg.fit`)** — o jogo escolhe o layout
    pela LARGURA do viewport em px CSS, então reduzir o quadrante estragava a tela.
    Solução: o `<webview>` fica com o tamanho real do quadrante e leva
    `setZoomFactor(largura_do_quadrante / cfg.fit.w)`. O viewport em px CSS é o tamanho
    físico dividido pelo zoom, então o jogo enxerga `cfg.fit.w` px de largura e o texto é
    rasterizado na resolução real — **nítido**.
    - **Já tentado e descartado:** `transform: scale()` num wrapper de tamanho fixo. Dá o
      viewport certo, mas desenha em 1300 px e encolhe a imagem depois; o usuário viu na
      hora ("parece resolução baixa"). Não voltar.
    - O zoom é arredondado para **baixo** (`Math.floor`, 3 casas): zoom menor = viewport
      maior, então ele nunca cai abaixo do alvo. Um pixel a menos cairia em
      `(max-width: 1280px)`, que é o layout estreito.
    - **`cfg.fit.w` mínimo é 1281**, porque o jogo vira o layout em
      `(min-width: 1281px)`. Padrão 1300 (folga). Ver seção 6.
    - **Miniatura não recebe viewport virtual** (`fitAtivo()` em `src/renderer.js`): ela
      aparece com ~270 px e o Chromium rasteriza na medida do viewport *virtual*, não na do
      quadrante, então manter 1300 px numa miniatura custa ~20x mais área de pintura que o
      layout estreito. Medido em 03/12/2026 (modo foco, 4 contas, página de teste com 420
      elementos animados): **70,6 fps com viewport virtual na miniatura, 97,3 fps sem — +38%**.
      Como miniatura é prévia, o layout estreito do jogo serve e ainda fica mais legível
      nesse tamanho. Custo: ao trocar de conta (`Ctrl+1..4`) o quadrante que vira miniatura
      refaz o layout para estreito, e o que ganha o foco volta para largo.
    - O wrapper `.fit` maior que o quadrante + `transform` perto de 1 (para contornar o
      piso de 25% de zoom do Chromium) **continua no código**, mas agora só pega num
      quadrante normal pequeno demais — com a miniatura fora, quase nunca roda.
    - Reaplicado em `did-start-loading` (antes de o jogo montar o layout), `dom-ready`,
      `ResizeObserver` de cada `.slot-body`, `resize` da janela e arrasto do guia.
    - Medido: grade 2x2 em janela 1440×900 → 1300×676 por conta; modo foco → 1301×893 na
      grande e 600×544 nas miniaturas (layout estreito, de propósito); janelas de 1024 a
      1700 → nunca abaixo de 1300.
    - **Custo do modo, medido em 03/12/2026** (4 contas, mesma página de teste, grade 2x2):
      desligado 115 fps · `fit.w` 1281 → 92 fps (−20%) · `fit.w` 1920 → 76 fps (−34%). O
      custo cresce com a LARGURA VIRTUAL, não com o tamanho do quadrante: o Chromium
      rasteriza na medida do viewport virtual. Se o usuário reclamar de travamento, as
      saídas são `Ctrl+L` (desliga) ou baixar a largura — mas 1300 → 1281 é só 1,5%, então
      na prática a escolha é ligado/desligado.

---

## 5. Estado atual (tudo testado rodando)

Funciona: 4 sessões isoladas; grade 2x2; modo foco com miniaturas ao vivo; **tamanho
original** (viewport virtual, item 12 abaixo); renomear, recarregar, silenciar, zoom,
ligar/desligar e janela própria por conta; "sair da conta" (limpa a partição); atalhos
`Ctrl+1..4 / G / T / L / R / M / H / +,-,0` (Cmd no macOS); "não dormir" (powerSaveBlocker);
painel lateral com o `pokeidleguide.io` (seletor de seção, largura arrastável, zoom próprio,
sessão separada); instalação de extensão por arquivo; diagnóstico; config salva sozinha em
`deck.json`.

**Extensão `/hunt for PokeIdle` (do Liang): confirmada carregando** sob Electron em
02/12/2026, versão 1.0.26, nas 4 partições (`ok: true` no log de `carregarExtensoes()` com
`POKEDECK_DEBUG=1`). O `.xpi` da pasta do perfil do Firefox serviu; não precisou do `.crx`.
Falta só confirmar com o usuário se, logado, a interface dela aparece e calcula direito
dentro de cada quadrante.

---

## 6. Dados do jogo e do guia (colhidos pelo diagnóstico, 02/12/2026)

Para a integração automática, caso a extensão não sirva.

**No jogo (`pokeidle.io/app`):**
- Nível do treinador: aparece no topo como `Nv 1438` (logo abaixo do nick). XP do treinador
  em `span#tr-xp-txt` (ex.: "7.485.595 / 103.176.700 xp").
- Pokémon em campo: bloco `div#ativo-card`, com `div.ativo-info` e a barra de XP em
  `div#ativo-card > div.ativo-info > div.barra.xp > span`. Texto visível: "EM CAMPO /
  Blastoise Nv 1439 / WATER / poder 5.614 / P2 / IV 162 / Q 1,600 / N 3,698".
- Hunt atual: `div#hud-hunt` e `button#eco-onde` (ex.: "Chimchar · nível 1000").
- `localStorage` útil: `nick`, `capturas-hist:<nick>`, `cm-filtros`. As chaves `sessao` e
  `sessao-hunt:<nick>` são token/sessão — **nunca despejar em arquivo** (o diagnóstico já
  omite por regex).

**Media queries do jogo (lidas do CSS em 02/12/2026, decidem o item 12):** a virada
principal é **`(min-width: 1281px)` / `(max-width: 1280px)`** — é ela que troca entre o
layout largo e o estreito. Há ajustes finos em `(max-width: 1439px) and (min-width: 1281px)`,
`(max-width: 1400px)`, `(max-width: 1600px)` e `(max-width: 2100px) and (min-width: 1281px)`,
e uma escada de breakpoints de celular (1100, 900, 820, 760, 700, 640, 560, 480, 420, 360…).
Também usa `(max-height: 660px)`, `(max-height: 560px)` e `(orientation: landscape)`.
Para ler de novo: `webview.executeJavaScript` varrendo `document.styleSheets` →
`cssRules` → `r.conditionText` quando `r.media`.

**No guia (`pokeidleguide.io/#hunt`):** só dois campos são obrigatórios —
`textarea#ph-ficha` (placeholder: "Copie no jogo, do nome do pokémon até 'Stats-base da
espécie', e cole aqui") e `input#ph-nivel` (number, nível do treinador). Opcionais:
`select#ph-bola`, `input#ph-aoe`, `select#ph-dia`, `input#ph-escudo`, campos de bestiário por
tipo (identificados por `aria-label`) e os botões `XP/h`, `Ouro/h`, `Shiny/h`, `Fragmento/h`.
Ao preencher por script, **disparar `input` e `change`**, senão o site não recalcula.

**Falta descobrir:** de onde exatamente sai "a ficha do pokémon" no DOM do jogo (o texto que
o usuário copia manualmente, do nome até "Stats-base da espécie"). Provavelmente no painel de
detalhe aberto pelo botão "i" ao lado do Pokémon da equipe. Um novo diagnóstico com esse
painel aberto resolve.

---

## 7. Próximos passos sugeridos

1. Com o usuário logado, confirmar que a `/hunt for PokeIdle` não só carrega (já confirmado)
   mas funciona dentro de cada quadrante.
2. **Plano B da integração**, se a extensão não bastar: ler Pokémon em campo + nível direto
   do webview com `executeJavaScript`, mostrar no cabeçalho de cada card e preencher
   `#ph-ficha` / `#ph-nivel` no painel do guia, re-preenchendo ao trocar de conta
   (`Ctrl+1..4`). Depende de descobrir a "ficha do pokémon" (seção 6).
3. Ícone: `assets/icon.png` é um desenho genérico de 4 quadrantes (evita IP de terceiros).
   Se trocar, manter desenho original.
4. Eventual: o modo fit renderiza em 1280 px e reduz, então em quadrante pequeno o texto do
   jogo fica pequeno. Se incomodar, a saída é oferecer larguras menores no seletor do painel
   **?** (já aceita 800..2560 em `ensureFitDefaults`), não voltar a encolher o viewport.

---

## 8. Convenções

- Interface, mensagens e comentários do código em **português**, sem acento nos comentários do
  código-fonte (para evitar problemas de encoding em build no Windows).
- Nada de dependência de runtime nova sem necessidade real — o `npm install` do usuário já é
  um ponto de atrito.
- Ao entregar mudanças: dizer **quais arquivos** mudaram e **em qual pasta** cada um vai
  (raiz vs `src/`). O usuário substitui arquivo por arquivo.
- Testar antes de entregar: o app sobe sob xvfb e os erros de JS aparecem com
  `POKEDECK_DEBUG=1`; screenshot confirma layout.
