# PokeDeck — 4 contas do PokeIdle numa janela só

App de desktop (Windows, macOS e Linux) que roda **até 4 contas do pokeidle.io ao mesmo
tempo, numa única janela**, cada uma com a **sessão isolada** — login, cookies e dados
separados, como se fossem 4 navegadores diferentes.

> Projeto de fã, **não oficial**. Sem ligação com o PokeIdle, a Nintendo, a Game Freak,
> a Creatures ou a The Pokémon Company.

---

## O que ele faz

- **4 sessões isoladas** (`persist:conta1` … `persist:conta4`). Você entra uma vez em cada
  conta e o login fica salvo no seu PC.
- **Grade 2x2** com as quatro contas à vista, ou **modo foco**: uma conta grande e as outras
  em miniaturas ao vivo na lateral.
- **Nada de "congelar" conta em segundo plano.** O app desliga os freios do Chromium
  (`backgroundThrottling`, timer throttling, renderer backgrounding), que são o motivo de
  uma aba parada "travar" o jogo idle. Quando você esconde as miniaturas, as contas vão para
  fora da tela **em tamanho normal**, em vez de serem removidas do layout.
- **Tamanho original (`Ctrl+L`)**: o pokeidle.io troca para um layout estreito abaixo de
  1281 px de largura, e é por isso que quatro quadrantes do mesmo tamanho ficavam
  esquisitos. Com **Tamanho original** ligado (o padrão), cada conta enxerga 1300 px de
  largura — o layout largo do jogo — mesmo num quadrante de 700 px. Isso é feito com o zoom
  do Chromium, não esticando a imagem, então o texto continua nítido. No botão **?**
  (*Atalhos e ajuda*) dá para escolher a largura (1281 a 1920): quanto maior, mais jogo cabe
  na tela e menor ele fica.
- **Miniaturas são prévias**: no modo foco, as miniaturas da direita usam o layout estreito
  do jogo, não o tamanho original. Além de ficar mais legível nesse tamanho, rende cerca de
  **38% mais quadros** — manter 1300 px de largura numa miniatura de 270 px é o desenho mais
  caro do app.
- **Travando?** Abra o **?** e veja a linha *Aceleração de vídeo*. Se estiver desligada, o
  Chromium está desenhando na CPU (atualizar o driver de vídeo costuma resolver). A outra
  saída é desligar o **Tamanho original** com `Ctrl+L`: ele custa cerca de 20% dos quadros,
  porque o jogo é desenhado na medida do viewport virtual.
- **Por conta:** renomear, recarregar, silenciar, zoom, ligar/desligar (libera memória,
  mantendo o login) e abrir em **janela própria**.
- **Login com Google/Discord funciona**: os popups de login abrem dentro do app, na mesma
  sessão da conta.
- **Painel do guia**: abre o [pokeidleguide.io](https://pokeidleguide.io) ao lado das contas
  (`Ctrl+H`), com um seletor de seção (Hunt, Pokédex, Calculadora de XP, Mercado, Precificar,
  Tier List…), zoom próprio e largura ajustável arrastando a divisória. Usa sessão separada
  das contas.
- **Extensões do Chrome** nas 4 contas: coloque cada extensão descompactada numa pasta
  dentro de `extensoes/` (ver abaixo) e ela é carregada em cada sessão, injetando a interface
  dentro de cada quadrante — é assim que dá para usar a `/hunt for PokeIdle` nas 4 contas.
- **Não dormir**: impede a tela de hibernar enquanto o deck estiver aberto.
- Tudo o que você configura fica salvo sozinho.

### O que ele NÃO faz
Ele **não joga por você**: não clica, não compra, não escolhe hunt, não automatiza nada.
É só um organizador de janelas das sessões que o próprio jogo permite.

---

## Como rodar

Precisa do [Node.js](https://nodejs.org) 18 ou mais novo.

```bash
npm install     # baixa o Electron (uma vez só, ~200 MB)
npm start       # abre o PokeDeck
```

Na primeira vez as 4 contas abrem na tela de login do pokeidle.io. Entre em cada uma: o
login de cada quadrante fica salvo separadamente.

## Como gerar um instalador (.exe, .dmg, AppImage)

Gere no mesmo sistema em que vai usar:

```bash
npm run dist:win     # Windows: instalador NSIS + versão portable (gerados no Windows)
npm run dist:mac     # macOS: .dmg
npm run dist:linux   # Linux: AppImage
```

Os arquivos saem na pasta `dist/`. No Windows saem dois: o instalador
`PokeDeck Setup 1.0.0.exe` e o portátil `PokeDeck 1.0.0.exe`, que roda sem instalar.

Dois avisos conhecidos no Windows:

- O SmartScreen reclama porque o app não é assinado: *Mais informações* → *Executar assim
  mesmo*.
- Se o build parar em `Cannot create symbolic link ... libcrypto.dylib`, é o
  electron-builder tentando extrair arquivos de macOS. Ligue o **Modo de Desenvolvedor** do
  Windows (Configurações → Privacidade e segurança → Para desenvolvedores), ou extraia o
  cache à mão, ignorando os symlinks:

  ```powershell
  $cache = "$env:LOCALAPPDATA\electron-builder\Cache\winCodeSign"
  $url = "https://github.com/electron-userland/electron-builder-binaries/releases/download/winCodeSign-2.6.0/winCodeSign-2.6.0.7z"
  Invoke-WebRequest $url -OutFile "$cache\winCodeSign-2.6.0.7z"
  .\node_modules\7zip-bin\win\x64\7za.exe x -y "$cache\winCodeSign-2.6.0.7z" "-o$cache\winCodeSign-2.6.0"
  ```

  Ele reclama de 2 symlinks e segue: são arquivos de macOS, inúteis aqui.

---

## Atalhos

| Atalho | O que faz |
|---|---|
| `Ctrl` + `1`…`4` | Amplia a conta; de novo volta para a grade |
| `Ctrl` + `G` | Alterna grade / foco |
| `Ctrl` + `H` | Abre ou fecha o painel do guia |
| `Ctrl` + `T` | Esconde ou mostra as miniaturas |
| `Ctrl` + `L` | Liga/desliga o tamanho original (1300 px de viewport por conta) |
| `Ctrl` + `R` | Recarrega a conta ativa |
| `Ctrl` + `Shift` + `R` | Recarrega todas |
| `Ctrl` + `M` | Silencia a conta ativa |
| `Ctrl` + `Shift` + `M` | Silencia todas |
| `Ctrl` + `+` / `-` / `0` | Zoom da conta ativa |

No macOS, use `Cmd` no lugar de `Ctrl`. Os atalhos funcionam **mesmo com o cursor dentro do
jogo**: o app captura a tecla antes da página.

**Botão direito na aba de uma conta:** renomear, recarregar, silenciar, janela própria,
desligar e *sair da conta* (apaga os dados daquela sessão — a conta no jogo não é afetada).

---

## Onde ficam os dados

Logins e configuração ficam só no seu computador, em:

- Windows: `%APPDATA%\pokedeck`
- macOS: `~/Library/Application Support/pokedeck`
- Linux: `~/.config/pokedeck`

A configuração fica em `deck.json` (nomes das contas, zoom, layout). As sessões ficam em
`Partitions/`. Apagar essa pasta é o mesmo que sair de todas as contas.

---

## Estrutura

```
main.js        processo principal: sessões isoladas, atalhos globais, janelas, config
preload.js     ponte segura entre a interface e o processo principal
src/index.html interface do deck
src/renderer.js layout (grade/foco), abas, zoom, som, menu de contexto
src/view.html  janela de uma conta só
src/style.css  tema
```

### Variável de ambiente

`POKEDECK_URL` troca o endereço que o app abre (padrão `https://pokeidle.io/app`).
`POKEDECK_DEBUG=1` mostra no terminal os erros da interface e das contas.

O tamanho original fica salvo em `deck.json`, na chave `fit` (`on` e `w`).

---

## Extensões (ex.: `/hunt for PokeIdle`)

O PokeDeck roda em Chromium, então ele carrega extensões do Chrome em cada uma das 4 contas.
Elas aparecem dentro do quadrante, como apareceriam no navegador.

**Pelo arquivo (mais fácil):** clique no **?** → **Instalar extensão de arquivo** e escolha o
`.xpi`, `.crx` ou `.zip`. O app descompacta sozinho — não precisa renomear nem usar 7-Zip.
Depois feche e abra o PokeDeck.

Como conseguir o arquivo:

- **Firefox**, se a extensão já estiver instalada: `about:support` → "Pasta do perfil" →
  "Abrir pasta" → pasta `extensions`. O arquivo `.xpi` está ali (o nome costuma ser um
  código). Copie para a Área de Trabalho e use esse arquivo.
- **Firefox**, sem instalar: na página da extensão no `addons.mozilla.org`, abra
  "Ver todas as versões" e, na lista, clique com o botão direito no link da versão →
  "Salvar link como".
- **Chrome**: baixe o `.crx`, ou copie a pasta de
  `%LOCALAPPDATA%\Google\Chrome\User Data\Default\Extensions\<id>\<versão>`.

**Pela pasta:** o botão **Abrir pasta** mostra onde ficam as extensões. Cada uma numa pasta
própria, com o `manifest.json` dentro dela.

No painel **?**, a lista mostra o que carregou e em quantas contas, ou o erro de cada uma.
Nem toda extensão funciona: o Electron suporta parte das APIs de extensão do Chrome.

---

## Diagnóstico

O botão **Gerar diagnóstico** (no painel **?**) grava um `diagnostico.json` com a estrutura da
página da conta ativa e dos campos do guia — útil para montar integrações. Chaves com cara de
token, senha ou sessão saem como `[omitido]`, mas confira antes de compartilhar.

---

## Aviso

Use com bom senso e respeitando as regras do PokeIdle. O app apenas abre as contas que o
jogo já permite; qualquer uso fora das regras é responsabilidade de quem usa.

Licença MIT.
