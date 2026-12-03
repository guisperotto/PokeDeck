'use strict';

const {
  app, BrowserWindow, ipcMain, session, shell, powerSaveBlocker, Menu, dialog,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { tirarCabecalhoCrx, extrairZip } = require('./zipx');

/* ------------------------------------------------------------------ *
 * PokeDeck - varias contas do pokeidle.io numa janela so.
 * Projeto de fa, nao oficial. Nao automatiza o jogo: apenas organiza
 * sessoes isoladas (uma por conta) numa mesma janela.
 * ------------------------------------------------------------------ */

const GAME_URL = process.env.POKEDECK_URL || 'https://pokeidle.io/app';
const MAX_SLOTS = 4;

// Jogo idle: o Chromium nao pode "congelar" as contas que estao atras.
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'IntensiveWakeUpThrottling,CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;
let powerBlockerId = null;
const detached = new Map();       // slotIndex -> BrowserWindow
const guestOwner = new Map();     // webContentsId do webview -> webContentsId do host

/* ----------------------------- config ----------------------------- */

const configPath = () => path.join(app.getPath('userData'), 'deck.json');

function defaultConfig() {
  return {
    mode: 'grid',
    focus: 0,
    thumbs: true,
    keepAwake: false,
    guide: { open: false, width: 380, url: 'https://pokeidleguide.io/#hunt', zoom: 1 },
    // Viewport virtual: cada conta enxerga fit.w px de largura, via zoom do
    // Chromium (ver nota em src/renderer.js).
    fit: { on: true, w: 1300 },
    window: { width: 1440, height: 900 },
    slots: Array.from({ length: MAX_SLOTS }, (_, i) => ({
      name: `Conta ${i + 1}`,
      on: true,
      muted: true,
      zoom: 1,
    })),
  };
}

function readConfig() {
  try {
    const raw = fs.readFileSync(configPath(), 'utf8');
    const saved = JSON.parse(raw);
    const base = defaultConfig();
    const cfg = { ...base, ...saved };
    cfg.slots = base.slots.map((s, i) => ({ ...s, ...(saved.slots?.[i] || {}) }));
    cfg.window = { ...base.window, ...(saved.window || {}) };
    cfg.guide = { ...base.guide, ...(saved.guide || {}) };
    cfg.fit = { ...base.fit, ...(saved.fit || {}) };
    return cfg;
  } catch {
    return defaultConfig();
  }
}

function writeConfig(cfg) {
  try {
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error('Nao deu para salvar a configuracao:', err.message);
    return false;
  }
}

/* --------------------------- atalhos ------------------------------ */

function parseShortcut(input) {
  if (input.type !== 'keyDown') return null;
  const mod = process.platform === 'darwin' ? input.meta : input.control;
  if (!mod || input.alt) return null;
  const key = String(input.key || '').toLowerCase();
  const shift = input.shift;

  if (['1', '2', '3', '4'].includes(key)) return { action: 'focus', slot: Number(key) - 1 };
  if (key === 'g') return { action: 'grid' };
  if (key === 'h') return { action: 'guide' };
  if (key === 'r') return { action: shift ? 'reload-all' : 'reload' };
  if (key === 'm') return { action: shift ? 'mute-all' : 'mute' };
  if (key === 't') return { action: 'thumbs' };
  if (key === 'l') return { action: 'fit' };
  if (key === '0') return { action: 'zoom-reset' };
  if (key === '+' || key === '=') return { action: 'zoom-in' };
  if (key === '-' || key === '_') return { action: 'zoom-out' };
  return null;
}

/* ------------------------- webviews (guests) ---------------------- */

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() !== 'webview') return;

  // Popups (login com Google/Discord) abrem como janela do app, mantendo
  // a MESMA sessao da conta - se abrissem no navegador de fora, o login falharia.
  contents.setWindowOpenHandler(({ url }) => {
    if (!/^https?:/i.test(url)) return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 520,
        height: 700,
        autoHideMenuBar: true,
        backgroundColor: '#0f1117',
        webPreferences: { nodeIntegration: false, contextIsolation: true },
      },
    };
  });

  // Teclas digitadas dentro do jogo nao sobem para a nossa interface:
  // capturamos os atalhos aqui e mandamos para a janela dona do webview.
  contents.on('before-input-event', (event, input) => {
    const combo = parseShortcut(input);
    if (!combo) return;
    const ownerId = guestOwner.get(contents.id);
    const owner = ownerId != null ? require('electron').webContents.fromId(ownerId) : null;
    if (owner && !owner.isDestroyed()) {
      event.preventDefault();
      owner.send('shortcut', combo);
    }
  });
});

/* --------------------------- janelas ------------------------------ */

function attachWebviewPrefs(wc) {
  wc.on('will-attach-webview', (_e, webPreferences) => {
    webPreferences.backgroundThrottling = false;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    delete webPreferences.preload;
  });
}

function createMainWindow() {
  const cfg = readConfig();

  mainWindow = new BrowserWindow({
    width: cfg.window.width,
    height: cfg.window.height,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0f1117',
    title: 'PokeDeck',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  attachWebviewPrefs(mainWindow.webContents);
  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

  mainWindow.on('close', () => {
    const current = readConfig();
    const [width, height] = mainWindow.getSize();
    writeConfig({ ...current, window: { width, height } });
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

function createDetachedWindow({ index, partition, name, muted, zoom }) {
  if (detached.has(index)) {
    detached.get(index).focus();
    return;
  }

  const win = new BrowserWindow({
    width: 1100,
    height: 820,
    backgroundColor: '#0f1117',
    title: `${name} - PokeDeck`,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  attachWebviewPrefs(win.webContents);

  const cfg = readConfig();
  const query = new URLSearchParams({
    partition,
    name,
    url: GAME_URL,
    muted: muted ? '1' : '0',
    zoom: String(zoom || 1),
    fit: cfg.fit.on ? '1' : '0',
    fw: String(cfg.fit.w),
  });
  win.loadFile(path.join(__dirname, 'src', 'view.html'), { search: `?${query.toString()}` });

  detached.set(index, win);
  win.on('closed', () => {
    detached.delete(index);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('slot:reattach', index);
    }
  });
}

/* ----------------------------- IPC -------------------------------- */

ipcMain.handle('app:info', () => ({
  gameUrl: GAME_URL,
  maxSlots: MAX_SLOTS,
  platform: process.platform,
  version: app.getVersion(),
  dataPath: app.getPath('userData'),
}));

ipcMain.handle('config:get', () => readConfig());
ipcMain.handle('config:set', (_e, cfg) => writeConfig(cfg));

ipcMain.handle('guest:register', (event, guestId) => {
  if (typeof guestId === 'number') guestOwner.set(guestId, event.sender.id);
  return true;
});

ipcMain.handle('session:clear', async (_e, partition) => {
  if (typeof partition !== 'string' || !partition.startsWith('persist:conta')) return false;
  const s = session.fromPartition(partition);
  await s.clearStorageData();
  await s.clearCache();
  return true;
});

ipcMain.handle('slot:detach', (_e, payload) => {
  createDetachedWindow(payload);
  return true;
});

ipcMain.handle('power:set', (_e, on) => {
  if (on && powerBlockerId == null) {
    powerBlockerId = powerSaveBlocker.start('prevent-display-sleep');
  } else if (!on && powerBlockerId != null) {
    powerSaveBlocker.stop(powerBlockerId);
    powerBlockerId = null;
  }
  return powerBlockerId != null;
});

ipcMain.handle('diag:save', (_e, data) => {
  const file = path.join(app.getPath('userData'), 'diagnostico.json');
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  try { shell.showItemInFolder(file); } catch { /* sem gerenciador de arquivos */ }
  return file;
});

/* Estado da aceleracao de video. Sem GPU, o Chromium desenha tudo na CPU e o
   modo "tamanho original" (que rasteriza na medida do viewport virtual) fica
   caro. Serve para o usuario saber se o travamento vem dai. */
ipcMain.handle('gpu:status', () => {
  let st = {};
  try { st = app.getGPUFeatureStatus() || {}; } catch { /* sem info */ }
  const comp = String(st.gpu_compositing || '');
  const rast = String(st.rasterization || '');
  return {
    acelerado: comp.startsWith('enabled') || rast.startsWith('enabled'),
    compositing: comp || 'desconhecido',
    rasterizacao: rast || 'desconhecido',
    tudo: st,
  };
});

ipcMain.handle('shell:open', (_e, url) => {
  if (/^https?:/i.test(url)) shell.openExternal(url);
  return true;
});


/* Log de diagnostico: rode com POKEDECK_DEBUG=1 para ver erros da interface. */
if (process.env.POKEDECK_DEBUG) {
  app.on('web-contents-created', (_e, contents) => {
    contents.on('console-message', (...args) => {
      const d = args[0] && typeof args[0] === 'object' && 'message' in args[0]
        ? args[0]
        : { level: args[1], message: args[2], lineNumber: args[3], sourceId: args[4] };
      console.log(`[${contents.getType()}][${d.level}] ${d.message} (${d.sourceId || ''}:${d.lineNumber || 0})`);
    });
    contents.on('render-process-gone', (_ev, details) => {
      console.log(`[${contents.getType()}] processo morreu:`, JSON.stringify(details));
    });
  });
}


/* -------------------------- extensoes ------------------------------ *
 * Carrega extensoes do Chrome (descompactadas) em cada conta, para que
 * assistentes como a "/hunt for PokeIdle" apareçam dentro do jogo.
 * Cada pasta dentro de <userData>/extensoes e uma extensao.
 * ------------------------------------------------------------------- */

const extDir = () => path.join(app.getPath('userData'), 'extensoes');
let extensoesCarregadas = [];

function acharManifest(pasta) {
  if (fs.existsSync(path.join(pasta, 'manifest.json'))) return pasta;
  // o descompactador costuma criar mais um nivel de pasta
  for (const nome of fs.readdirSync(pasta)) {
    const sub = path.join(pasta, nome);
    try {
      if (fs.statSync(sub).isDirectory() && fs.existsSync(path.join(sub, 'manifest.json'))) return sub;
    } catch { /* ignora */ }
  }
  return null;
}

async function carregarExtensoes() {
  const dir = extDir();
  const resultados = [];
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignora */ }

  let pastas = [];
  try {
    pastas = fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(dir, d.name));
  } catch { /* ignora */ }

  for (let i = 1; i <= MAX_SLOTS; i++) {
    const ses = session.fromPartition(`persist:conta${i}`);
    for (const pasta of pastas) {
      const alvo = acharManifest(pasta);
      if (!alvo) {
        resultados.push({ conta: i, nome: path.basename(pasta), ok: false, erro: 'manifest.json nao encontrado' });
        continue;
      }
      try {
        const ext = await ses.loadExtension(alvo, { allowFileAccess: true });
        resultados.push({ conta: i, nome: ext.name, versao: ext.version, ok: true });
      } catch (err) {
        resultados.push({ conta: i, nome: path.basename(pasta), ok: false, erro: String(err && err.message ? err.message : err) });
      }
    }
  }

  extensoesCarregadas = resultados;
  if (process.env.POKEDECK_DEBUG) console.log('extensoes:', JSON.stringify(resultados, null, 2));
  return resultados;
}

ipcMain.handle('ext:list', () => extensoesCarregadas);
function instalarDeArquivo(arquivo) {
  const base = path.basename(arquivo)
    .replace(/\.(xpi|crx|zip)$/i, '')
    .replace(/[^\w.-]+/g, '-')
    .slice(0, 40) || 'extensao';

  const destino = path.join(extDir(), base);
  fs.rmSync(destino, { recursive: true, force: true });
  fs.mkdirSync(destino, { recursive: true });

  const bruto = fs.readFileSync(arquivo);
  const arquivos = extrairZip(tirarCabecalhoCrx(bruto), destino);
  const manifest = acharManifest(destino);

  if (!manifest) {
    fs.rmSync(destino, { recursive: true, force: true });
    throw new Error('Extrai o arquivo, mas nao achei manifest.json dentro dele.');
  }

  let nome = base;
  try {
    const m = JSON.parse(fs.readFileSync(path.join(manifest, 'manifest.json'), 'utf8'));
    if (m.name) nome = String(m.name).replace(/^__MSG_.*__$/, base);
  } catch { /* usa o nome do arquivo */ }

  return { ok: true, nome, pasta: destino, arquivos };
}

ipcMain.handle('ext:install', async () => {
  const escolha = await dialog.showOpenDialog({
    title: 'Escolha a extensao (.xpi, .crx ou .zip)',
    properties: ['openFile'],
    filters: [{ name: 'Extensao', extensions: ['xpi', 'crx', 'zip'] }],
  });
  if (escolha.canceled || !escolha.filePaths.length) return { cancelado: true };

  try {
    return instalarDeArquivo(escolha.filePaths[0]);
  } catch (err) {
    return { ok: false, erro: String(err && err.message ? err.message : err) };
  }
});

ipcMain.handle('ext:folder', () => {
  const dir = extDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignora */ }
  shell.openPath(dir);
  return dir;
});

/* ----------------------------- boot ------------------------------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(
      process.platform === 'darwin'
        ? Menu.buildFromTemplate([
          { role: 'appMenu' },
          { role: 'editMenu' },
          { role: 'windowMenu' },
        ])
        : null,
    );

    await carregarExtensoes();
    createMainWindow();
    const cfg = readConfig();
    if (cfg.keepAwake) powerBlockerId = powerSaveBlocker.start('prevent-display-sleep');

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
