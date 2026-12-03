'use strict';

/* PokeDeck - interface do deck de contas. */

const MAX = 4;
const THUMB_ZOOM = 0.45;
const ZOOM_MIN = 0.4;
const ZOOM_MAX = 1.6;
const ZOOM_STEP = 0.1;

/* Viewports virtuais oferecidos no painel "?". O jogo troca para o layout
   estreito quando o viewport fica estreito. */
/* O pokeidle.io vira o layout em (min-width: 1281px) / (max-width: 1280px), e tem
   ajustes finos em 1440, 1600 e 2100. Por isso nada abaixo de 1281 aqui: seria
   pedir o layout estreito de volta. 1300 da uma folga e mantem o jogo o maior
   possivel na tela. */
const FIT_SIZES = [1281, 1300, 1366, 1440, 1600, 1920];
const FIT_MIN = 1281;
const FIT_FALLBACK = { on: true, w: 1300 };

let info = null;
let cfg = null;
let saveTimer = null;

const cards = new Array(MAX).fill(null);   // <section class="slot">
const views = new Array(MAX).fill(null);   // <webview>
const detachedSlots = new Set();
let guideView = null;

const $ = (id) => document.getElementById(id);
const els = {};

/* ------------------------------- boot ----------------------------- */

window.addEventListener('DOMContentLoaded', init);

async function init() {
  els.stage = $('stage');
  els.tabs = $('tabs');
  els.empty = $('empty');
  els.ctx = $('ctx');
  els.overlay = $('overlay');
  els.help = $('help');

  info = await window.deck.info();
  cfg = await window.deck.getConfig();

  $('help-path').textContent = `Logins e configuracao ficam em: ${info.dataPath}`;

  ensureGuideDefaults();
  ensureFitDefaults();
  buildFitOptions();
  buildCards();
  bindUi();
  bindResizer();
  applyGuide();
  window.addEventListener('resize', scheduleFit);

  for (let i = 0; i < MAX; i++) if (cfg.slots[i].on) mountView(i);
  render();
}

/* ------------------------------ cards ----------------------------- */

function buildCards() {
  for (let i = 0; i < MAX; i++) {
    const card = document.createElement('section');
    card.className = 'slot';
    card.dataset.i = String(i);

    card.innerHTML = `
      <div class="slot-head">
        <span class="name"></span>
        <span class="zoom"></span>
        <div class="acts">
          <button data-act="focus" title="Ampliar (Ctrl+${i + 1})">&#9974;</button>
          <button data-act="reload" title="Recarregar">&#8635;</button>
          <button data-act="mute" title="Som">&#128266;</button>
          <button data-act="zoom-out" title="Zoom -">&minus;</button>
          <button data-act="zoom-in" title="Zoom +">+</button>
          <button data-act="detach" title="Abrir em janela propria">&#10697;</button>
          <button data-act="power" class="danger" title="Desligar esta conta">&#9211;</button>
        </div>
      </div>
      <div class="slot-body">
        <div class="fit" data-role="fit"></div>
        <div class="veil hidden" data-role="veil"></div>
      </div>`;

    els.stage.appendChild(card);
    cards[i] = card;

    // Mudou o tamanho do quadrante (janela, guia, troca de layout): recalcula a reducao.
    if (window.ResizeObserver) {
      new ResizeObserver(scheduleFit).observe(card.querySelector('.slot-body'));
    }
  }

  els.stage.addEventListener('click', onStageClick);
}

function body(i) { return cards[i].querySelector('.slot-body'); }
function fitBox(i) { return cards[i].querySelector('[data-role="fit"]'); }
function veil(i) { return cards[i].querySelector('[data-role="veil"]'); }

function showVeil(i, html) {
  const v = veil(i);
  v.innerHTML = html;
  v.classList.remove('hidden');
}

function hideVeil(i) { veil(i).classList.add('hidden'); }

/* ---------------------------- webviews ---------------------------- */

function mountView(i) {
  if (views[i] || detachedSlots.has(i)) return;

  showVeil(i, '<div class="spin"></div><div>Abrindo o pokeidle.io...</div>');

  const wv = document.createElement('webview');
  wv.setAttribute('partition', `persist:conta${i + 1}`);
  wv.setAttribute('src', info.gameUrl);
  wv.setAttribute('allowpopups', '');
  wv.setAttribute('webpreferences', 'backgroundThrottling=no');

  wv.addEventListener('dom-ready', () => {
    hideVeil(i);
    try { window.deck.registerGuest(wv.getWebContentsId()); } catch { /* ignora */ }
    applyAudio(i);
    applyFit(i);
  });

  wv.addEventListener('did-finish-load', () => hideVeil(i));

  // Zoom o quanto antes: se o jogo carregar com o viewport estreito do quadrante,
  // ele monta o layout estreito e so conserta no resize seguinte.
  wv.addEventListener('did-start-loading', () => applyFit(i));

  wv.addEventListener('did-fail-load', (e) => {
    // Quadros internos da pagina (pixels de rastreio, anuncios) falham o tempo todo
    // e nao tem nada a ver com o jogo: so a pagina principal interessa aqui.
    if (!e.isMainFrame) return;
    if (e.errorCode === -3) return; // navegacao cancelada: normal
    showVeil(i, `<div>Nao deu para carregar o jogo.<br>
                 <small>${escapeHtml(e.errorDescription || '')}</small><br>
                 <small>${escapeHtml(e.validatedURL || '')}</small></div>
                 <button class="btn" data-act="retry">Tentar de novo</button>`);
  });

  fitBox(i).appendChild(wv);
  views[i] = wv;
  applyFit(i);
}

function unmountView(i) {
  const wv = views[i];
  if (wv) wv.remove();
  views[i] = null;
  hideVeil(i);
}

/* Miniatura nao recebe viewport virtual: ela aparece com ~270 px, e manter o
   layout largo ali custa caro (o Chromium rasteriza na medida do viewport
   virtual, nao na do quadrante). Como miniatura e so previa, o layout estreito
   do jogo serve - e ainda fica mais legivel nesse tamanho. */
function fitAtivo(i) {
  return !!cfg.fit.on && !cards[i].classList.contains("thumb");
}

function applyZoom(i) {
  const wv = views[i];
  if (!wv) return;

  // No modo "tamanho original" quem manda e o viewport virtual: o zoom e
  // calculado a partir do tamanho do quadrante (ver fitZoom) e ja inclui o
  // zoom escolhido pelo usuario.
  if (fitAtivo(i)) {
    try { wv.setZoomFactor(fitZoom(i)); } catch { /* ainda nao pronto */ }
    return;
  }

  const isThumb = cards[i].classList.contains('thumb');
  const factor = cfg.slots[i].zoom * (isThumb ? THUMB_ZOOM : 1);
  try { wv.setZoomFactor(factor); } catch { /* ainda nao pronto */ }
}


function applyAudio(i) {
  const wv = views[i];
  if (!wv) return;
  try { wv.setAudioMuted(!!cfg.slots[i].muted); } catch { /* ainda nao pronto */ }
}

/* ----------------------------- layout ----------------------------- */

function liveSlots() {
  const out = [];
  for (let i = 0; i < MAX; i++) if (cfg.slots[i].on && !detachedSlots.has(i)) out.push(i);
  return out;
}

function render() {
  renderTabs();
  renderHeads();
  applyLayout();
  for (let i = 0; i < MAX; i++) { applyZoom(i); applyAudio(i); }
  applyFitAll();
  renderTools();
  save();
}

function applyLayout() {
  const live = liveSlots();

  for (let i = 0; i < MAX; i++) {
    const card = cards[i];
    card.classList.toggle('hidden', !live.includes(i));
    card.classList.remove('offscreen', 'thumb', 'is-active');
    card.style.gridArea = '';
    card.classList.toggle('is-off', !cfg.slots[i].on);
  }

  els.empty.classList.toggle('hidden', live.length > 0);
  if (!live.length) {
    els.stage.style.gridTemplateColumns = '1fr';
    els.stage.style.gridTemplateRows = '1fr';
    return;
  }

  const focusValid = cfg.mode === 'focus' && live.includes(cfg.focus);
  if (focusValid) {
    const thumbs = live.filter((i) => i !== cfg.focus);
    const showThumbs = cfg.thumbs && thumbs.length > 0;
    const rows = showThumbs ? thumbs.length : 1;

    els.stage.style.gridTemplateColumns = showThumbs ? '1fr var(--thumb-w)' : '1fr';
    els.stage.style.gridTemplateRows = `repeat(${rows}, 1fr)`;

    cards[cfg.focus].style.gridArea = `1 / 1 / ${rows + 1} / 2`;
    cards[cfg.focus].classList.add('is-active');

    thumbs.forEach((idx, k) => {
      if (showThumbs) {
        cards[idx].style.gridArea = `${k + 1} / 2 / ${k + 2} / 3`;
        cards[idx].classList.add('thumb');
      } else {
        // Fora da tela, mas em tamanho cheio: a conta continua rodando.
        cards[idx].classList.add('offscreen');
      }
    });
    return;
  }

  const n = live.length;
  const cols = n === 1 ? 1 : 2;
  const rows = n <= 2 ? 1 : 2;
  els.stage.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  els.stage.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
  live.forEach((idx, k) => {
    const r = Math.floor(k / cols) + 1;
    const c = (k % cols) + 1;
    cards[idx].style.gridArea = `${r} / ${c} / ${r + 1} / ${c + 1}`;
    if (idx === cfg.focus) cards[idx].classList.add('is-active');
  });
}

/* --------------------- viewport virtual (fit) ---------------------- */
/* O pokeidle.io escolhe o layout pela LARGURA do viewport em px CSS, e e por
   isso que quatro quadrantes do mesmo tamanho ficavam "esquisitos".
   Truque: o <webview> fica com o tamanho real do quadrante e recebe
   setZoomFactor(largura_do_quadrante / cfg.fit.w). O viewport em px CSS e o
   tamanho fisico dividido pelo zoom, entao o jogo enxerga cfg.fit.w px de
   largura - layout largo - e o texto e rasterizado na resolucao real, nitido.
   NAO voltar para transform: scale(): tambem da o viewport certo, mas desenha
   em cfg.fit.w e encolhe a imagem depois, e ai as letras ficam borradas.
   Tambem nao adianta so encolher o elemento: ai o viewport encolhe junto. */

const FIT_Z_MIN = 0.25;   // piso do Chromium: ele nao aplica menos que isso
const FIT_Z_MAX = 5;

let fitTimer = null;

function ensureFitDefaults() {
  cfg.fit = { ...FIT_FALLBACK, ...(cfg.fit || {}) };
  cfg.fit.on = !!cfg.fit.on;
  cfg.fit.w = clamp(Math.round(cfg.fit.w) || FIT_FALLBACK.w, FIT_MIN, 2560);
  delete cfg.fit.fill;   // versoes antigas; hoje o quadrante e sempre preenchido
  delete cfg.fit.h;
}

function buildFitOptions() {
  const sel = $('fit-size');
  sel.innerHTML = '';
  const lista = FIT_SIZES.slice();
  if (!lista.includes(cfg.fit.w)) lista.push(cfg.fit.w);
  lista.sort((a, b) => a - b);
  for (const w of lista) {
    const opt = document.createElement('option');
    opt.value = String(w);
    opt.textContent = w + ' px de largura';
    sel.appendChild(opt);
  }
}

function scheduleFit() {
  if (fitTimer) return;
  fitTimer = requestAnimationFrame(() => { fitTimer = null; applyFitAll(); });
}

function applyFitAll() {
  for (let i = 0; i < MAX; i++) applyFit(i);
}

/* Zoom que faz o viewport da conta medir cfg.fit.w px CSS de largura. O zoom
   escolhido pelo usuario entra como multiplicador: 1,2 = letras maiores e
   menos jogo na tela (viewport de cfg.fit.w / 1,2). */
function fitZoom(i) {
  const bw = body(i).clientWidth;
  const zoomUsuario = cfg.slots[i].zoom || 1;
  if (bw < 2) return zoomUsuario;
  // Arredonda para BAIXO: zoom menor = viewport maior, entao o viewport nunca
  // cai abaixo de cfg.fit.w. Um pixel a menos jogaria o jogo no media query
  // (max-width: 1280px), que e o layout estreito.
  const z = (bw / cfg.fit.w) * zoomUsuario;
  return clamp(Math.floor(z * 1000) / 1000, FIT_Z_MIN, FIT_Z_MAX);
}

function applyFit(i) {
  const card = cards[i];
  const box = card && fitBox(i);
  if (!box) return;

  const solto = () => {
    box.style.width = '';
    box.style.height = '';
    box.style.transform = '';
  };

  if (!fitAtivo(i)) { solto(); applyZoom(i); return; }

  const el = body(i);
  const bw = el.clientWidth;
  const bh = el.clientHeight;
  const alvo = (bw / cfg.fit.w) * (cfg.slots[i].zoom || 1);

  if (bw < 2 || bh < 2 || alvo >= FIT_Z_MIN) { solto(); applyZoom(i); return; }

  // Quadrante pequeno demais (miniatura): o Chromium nao desce de 25% de zoom,
  // entao so o zoom nao chega no viewport pedido. Damos ao webview um tamanho
  // MAIOR que o quadrante - o bastante para 25% de zoom dar cfg.fit.w px - e
  // encolhemos a diferenca com transform. A reducao que sobra e pequena (perto
  // de 1), entao quase nao borra, diferente de escalar os 1300 px inteiros.
  const escala = alvo / FIT_Z_MIN;
  box.style.width = Math.ceil(bw / escala) + 'px';
  box.style.height = Math.ceil(bh / escala) + 'px';
  box.style.transform = 'scale(' + (Math.floor(escala * 1000) / 1000) + ')';
  applyZoom(i);
}

function renderTabs() {
  els.tabs.innerHTML = '';
  for (let i = 0; i < MAX; i++) {
    const s = cfg.slots[i];
    const tab = document.createElement('button');
    tab.className = 'tab';
    tab.dataset.i = String(i);
    if (!s.on) tab.classList.add('off');
    if (s.on && cfg.mode === 'focus' && cfg.focus === i) tab.classList.add('active');

    const extra = [];
    if (s.muted && s.on) extra.push('&#128263;');
    if (detachedSlots.has(i)) extra.push('&#10697;');

    tab.innerHTML = `<span class="dot"></span><span class="label">${escapeHtml(s.name)}</span>
                     <span class="badge">${extra.join(' ')}</span>`;

    tab.addEventListener('click', () => {
      if (!cfg.slots[i].on) { setPower(i, true); return; }
      if (detachedSlots.has(i)) return;
      if (cfg.mode === 'focus' && cfg.focus === i) cfg.mode = 'grid';
      else { cfg.mode = 'focus'; cfg.focus = i; }
      render();
    });

    tab.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      openCtx(i, ev.clientX, ev.clientY);
    });

    els.tabs.appendChild(tab);
  }
}

function renderHeads() {
  for (let i = 0; i < MAX; i++) {
    const s = cfg.slots[i];
    cards[i].querySelector('.name').textContent = s.name;
    cards[i].querySelector('.zoom').textContent = s.zoom === 1 ? '' : `${Math.round(s.zoom * 100)}%`;
    const muteBtn = cards[i].querySelector('[data-act="mute"]');
    muteBtn.innerHTML = s.muted ? '&#128263;' : '&#128266;';
    muteBtn.title = s.muted ? 'Sem som (clique para ligar)' : 'Com som (clique para silenciar)';
  }
}

function renderTools() {
  $('btn-mode').textContent = cfg.mode === 'focus' ? 'Foco' : 'Grade';
  $('btn-thumbs').classList.toggle('on', !!cfg.thumbs);
  $('btn-fit').classList.toggle('on', !!cfg.fit.on);
  $('btn-fit').title = cfg.fit.on
    ? 'Tamanho original ligado: cada conta enxerga ' + cfg.fit.w + ' px de largura (Ctrl+L)'
    : 'Tamanho original desligado: o jogo usa o tamanho real do quadrante (Ctrl+L)';
  $('fit-size').value = String(cfg.fit.w);
  $('fit-size').disabled = !cfg.fit.on;
  $('btn-awake').classList.toggle('on', !!cfg.keepAwake);
  const allMuted = cfg.slots.every((s) => s.muted);
  $('btn-mute-all').innerHTML = allMuted ? '&#128263; Todas' : '&#128266; Todas';
}

/* ----------------------------- acoes ------------------------------ */

function setPower(i, on) {
  cfg.slots[i].on = on;
  if (on) mountView(i);
  else unmountView(i);
  if (!on && cfg.focus === i) cfg.mode = 'grid';
  render();
}

function activeSlot() {
  const live = liveSlots();
  if (!live.length) return -1;
  return live.includes(cfg.focus) ? cfg.focus : live[0];
}

function doAct(act, i) {
  switch (act) {
    case 'focus':
      if (cfg.mode === 'focus' && cfg.focus === i) cfg.mode = 'grid';
      else { cfg.mode = 'focus'; cfg.focus = i; }
      render();
      break;
    case 'reload':
      if (views[i]) views[i].reload();
      break;
    case 'retry':
      unmountView(i);
      mountView(i);
      break;
    case 'mute':
      cfg.slots[i].muted = !cfg.slots[i].muted;
      render();
      break;
    case 'zoom-in':
      cfg.slots[i].zoom = clamp(round2(cfg.slots[i].zoom + ZOOM_STEP), ZOOM_MIN, ZOOM_MAX);
      render();
      break;
    case 'zoom-out':
      cfg.slots[i].zoom = clamp(round2(cfg.slots[i].zoom - ZOOM_STEP), ZOOM_MIN, ZOOM_MAX);
      render();
      break;
    case 'zoom-reset':
      cfg.slots[i].zoom = 1;
      render();
      break;
    case 'detach':
      detachSlot(i);
      break;
    case 'power':
      setPower(i, false);
      break;
    default:
      break;
  }
}

function onStageClick(ev) {
  const btn = ev.target.closest('button[data-act]');
  if (!btn) return;
  const card = ev.target.closest('.slot');
  if (!card) return;
  doAct(btn.dataset.act, Number(card.dataset.i));
}

async function detachSlot(i) {
  detachedSlots.add(i);
  unmountView(i);
  if (cfg.focus === i) cfg.mode = 'grid';
  render();
  await window.deck.detach({
    index: i,
    partition: `persist:conta${i + 1}`,
    name: cfg.slots[i].name,
    muted: cfg.slots[i].muted,
    zoom: cfg.slots[i].zoom,
  });
}

/* --------------------------- menu de contexto --------------------- */

function openCtx(i, x, y) {
  const s = cfg.slots[i];
  const items = [];

  if (s.on) {
    items.push(['Renomear', () => renameSlot(i)]);
    items.push(['Recarregar', () => doAct('reload', i)]);
    items.push([s.muted ? 'Ligar o som' : 'Silenciar', () => doAct('mute', i)]);
    items.push(['Zoom 100%', () => doAct('zoom-reset', i)]);
    items.push(['Abrir em janela propria', () => detachSlot(i)]);
    items.push(['hr']);
    items.push(['Desligar esta conta', () => setPower(i, false)]);
    items.push(['Sair da conta (apagar dados)', () => logoutSlot(i), 'danger']);
  } else {
    items.push(['Ligar esta conta', () => setPower(i, true)]);
    items.push(['Renomear', () => renameSlot(i)]);
    items.push(['hr']);
    items.push(['Sair da conta (apagar dados)', () => logoutSlot(i), 'danger']);
  }

  els.ctx.innerHTML = '';
  for (const item of items) {
    if (item[0] === 'hr') { els.ctx.appendChild(document.createElement('hr')); continue; }
    const [label, fn, cls] = item;
    const b = document.createElement('button');
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener('click', () => { closeCtx(); fn(); });
    els.ctx.appendChild(b);
  }

  els.ctx.classList.remove('hidden');
  const rect = els.ctx.getBoundingClientRect();
  els.ctx.style.left = `${Math.min(x, window.innerWidth - rect.width - 8)}px`;
  els.ctx.style.top = `${Math.min(y, window.innerHeight - rect.height - 8)}px`;
}

function closeCtx() { els.ctx.classList.add('hidden'); }

async function logoutSlot(i) {
  const ok = await confirmModal(
    `Apagar os dados da sessao "${cfg.slots[i].name}"?`,
    'Isso desconecta essa conta no app. O jogo e a conta em si nao sao afetados.',
  );
  if (!ok) return;
  const wasOn = cfg.slots[i].on;
  unmountView(i);
  await window.deck.clearSession(`persist:conta${i + 1}`);
  if (wasOn) mountView(i);
  render();
}

/* ------------------------------ modais ---------------------------- */

function openModal({ title, note, value, placeholder, okLabel, inputVisible = true }) {
  return new Promise((resolve) => {
    const input = $('modal-input');
    $('modal-title').textContent = title;
    const noteEl = $('modal-note');
    noteEl.textContent = note || '';
    noteEl.classList.toggle('hidden', !note);
    $('modal-ok').textContent = okLabel || 'Salvar';
    input.classList.toggle('hidden', !inputVisible);
    input.value = value || '';
    input.placeholder = placeholder || '';
    els.overlay.classList.remove('hidden');
    if (inputVisible) { input.focus(); input.select(); }

    const done = (result) => {
      els.overlay.classList.add('hidden');
      $('modal-ok').removeEventListener('click', onOk);
      $('modal-cancel').removeEventListener('click', onCancel);
      input.removeEventListener('keydown', onKey);
      resolve(result);
    };
    const onOk = () => done(inputVisible ? input.value.trim() : true);
    const onCancel = () => done(null);
    const onKey = (ev) => {
      if (ev.key === 'Enter') onOk();
      if (ev.key === 'Escape') onCancel();
    };

    $('modal-ok').addEventListener('click', onOk);
    $('modal-cancel').addEventListener('click', onCancel);
    input.addEventListener('keydown', onKey);
  });
}

async function renameSlot(i) {
  const name = await openModal({
    title: 'Nome da conta',
    value: cfg.slots[i].name,
    placeholder: 'Ex.: Principal, Shiny hunter...',
  });
  if (!name) return;
  cfg.slots[i].name = name.slice(0, 24);
  render();
}

async function confirmModal(title, note) {
  const res = await openModal({ title, note, okLabel: 'Apagar', inputVisible: false });
  return res === true;
}

/* ---------------------------- interface --------------------------- */

function bindUi() {
  $('btn-mode').addEventListener('click', () => {
    cfg.mode = cfg.mode === 'focus' ? 'grid' : 'focus';
    if (cfg.mode === 'focus' && !liveSlots().includes(cfg.focus)) cfg.focus = liveSlots()[0] ?? 0;
    render();
  });

  $('btn-thumbs').addEventListener('click', () => { cfg.thumbs = !cfg.thumbs; render(); });

  $('btn-fit').addEventListener('click', () => { cfg.fit.on = !cfg.fit.on; render(); });

  $('fit-size').addEventListener('change', (ev) => {
    const w = Number(ev.target.value);
    if (w) cfg.fit.w = w;
    ensureFitDefaults();
    render();
  });

  $('btn-reload-all').addEventListener('click', () => {
    for (const i of liveSlots()) if (views[i]) views[i].reload();
  });

  $('btn-mute-all').addEventListener('click', () => {
    const allMuted = cfg.slots.every((s) => s.muted);
    cfg.slots.forEach((s) => { s.muted = !allMuted; });
    render();
  });

  $('btn-awake').addEventListener('click', async () => {
    cfg.keepAwake = !cfg.keepAwake;
    await window.deck.setKeepAwake(cfg.keepAwake);
    render();
  });

  $('btn-guide').addEventListener('click', () => toggleGuide());
  $('guide-close').addEventListener('click', () => toggleGuide(false));
  $('guide-reload').addEventListener('click', () => { if (guideView) guideView.reload(); });
  $('guide-zoom-in').addEventListener('click', () => zoomGuide(ZOOM_STEP));
  $('guide-zoom-out').addEventListener('click', () => zoomGuide(-ZOOM_STEP));
  $('guide-section').addEventListener('change', (ev) => setGuideSection(ev.target.value));

  $('btn-diag').addEventListener('click', () => { runDiagnostics(); });

  $('btn-ext-install').addEventListener('click', async () => {
    const r = await window.deck.extInstall();
    if (!r || r.cancelado) return;
    await openModal({
      title: r.ok ? 'Extensao instalada' : 'Nao deu certo',
      note: r.ok
        ? `${r.nome} (${r.arquivos} arquivos). Feche e abra o PokeDeck para ela entrar nas 4 contas.`
        : r.erro,
      okLabel: 'Ok',
      inputVisible: false,
    });
    renderExtensoes();
  });

  $('btn-ext-folder').addEventListener('click', async () => {
    const dir = await window.deck.extFolder();
    await openModal({
      title: 'Pasta de extensoes',
      note: `${dir} — coloque cada extensao numa pasta propria aqui e reinicie o PokeDeck.`,
      okLabel: 'Ok',
      inputVisible: false,
    });
  });

  $('btn-help').addEventListener('click', () => {
    els.help.classList.toggle('hidden');
    if (!els.help.classList.contains('hidden')) { renderExtensoes(); renderVideo(); }
  });
  $('help-close').addEventListener('click', () => els.help.classList.add('hidden'));

  els.overlay.addEventListener('mousedown', (ev) => {
    if (ev.target === els.overlay) $('modal-cancel').click();
  });

  window.addEventListener('mousedown', (ev) => {
    if (!els.ctx.contains(ev.target)) closeCtx();
  });

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { closeCtx(); els.help.classList.add('hidden'); return; }
    const combo = comboFromEvent(ev);
    if (!combo) return;
    ev.preventDefault();
    runShortcut(combo);
  });

  // Atalhos digitados com o foco dentro do jogo chegam pelo processo principal.
  window.deck.onShortcut(runShortcut);

  window.deck.onReattach((i) => {
    detachedSlots.delete(i);
    if (cfg.slots[i].on) mountView(i);
    render();
  });
}

function comboFromEvent(ev) {
  const mod = info && info.platform === 'darwin' ? ev.metaKey : ev.ctrlKey;
  if (!mod || ev.altKey) return null;
  const key = String(ev.key || '').toLowerCase();
  if (['1', '2', '3', '4'].includes(key)) return { action: 'focus', slot: Number(key) - 1 };
  if (key === 'g') return { action: 'grid' };
  if (key === 'h') return { action: 'guide' };
  if (key === 't') return { action: 'thumbs' };
  if (key === 'l') return { action: 'fit' };
  if (key === 'r') return { action: ev.shiftKey ? 'reload-all' : 'reload' };
  if (key === 'm') return { action: ev.shiftKey ? 'mute-all' : 'mute' };
  if (key === '0') return { action: 'zoom-reset' };
  if (key === '+' || key === '=') return { action: 'zoom-in' };
  if (key === '-' || key === '_') return { action: 'zoom-out' };
  return null;
}

function runShortcut(combo) {
  const active = activeSlot();
  switch (combo.action) {
    case 'focus': {
      const i = combo.slot;
      if (!cfg.slots[i].on) { setPower(i, true); cfg.mode = 'focus'; cfg.focus = i; render(); return; }
      doAct('focus', i);
      return;
    }
    case 'grid':
      $('btn-mode').click();
      return;
    case 'guide':
      toggleGuide();
      return;
    case 'thumbs':
      $('btn-thumbs').click();
      return;
    case 'fit':
      $('btn-fit').click();
      return;
    case 'reload-all':
      $('btn-reload-all').click();
      return;
    case 'mute-all':
      $('btn-mute-all').click();
      return;
    default:
      if (active >= 0) doAct(combo.action, active);
  }
}


/* ------------------------- painel do guia ------------------------- */

const GUIDE_BASE = 'https://pokeidleguide.io/';

function ensureGuideDefaults() {
  cfg.guide = {
    open: false, width: 380, url: `${GUIDE_BASE}#hunt`, zoom: 1,
    ...(cfg.guide || {}),
  };
}

function guideHash() {
  const i = cfg.guide.url.indexOf('#');
  return i >= 0 ? cfg.guide.url.slice(i) : '#hunt';
}

function mountGuide() {
  if (guideView) return;
  const wv = document.createElement('webview');
  wv.setAttribute('partition', 'persist:guia');
  wv.setAttribute('src', cfg.guide.url);
  wv.setAttribute('allowpopups', '');
  wv.setAttribute('webpreferences', 'backgroundThrottling=no');
  wv.addEventListener('dom-ready', () => {
    try { window.deck.registerGuest(wv.getWebContentsId()); } catch { /* ignora */ }
    applyGuideZoom();
  });
  $('guide-body').appendChild(wv);
  guideView = wv;
}

function unmountGuide() {
  if (guideView) guideView.remove();
  guideView = null;
}

function applyGuideZoom() {
  if (!guideView) return;
  try { guideView.setZoomFactor(cfg.guide.zoom); } catch { /* ainda nao pronto */ }
}

function applyGuide() {
  const open = !!cfg.guide.open;
  $('guide').classList.toggle('hidden', !open);
  $('resizer').classList.toggle('hidden', !open);
  $('btn-guide').classList.toggle('on', open);
  if (!open) { unmountGuide(); return; }
  $('guide').style.width = `${cfg.guide.width}px`;
  $('guide-section').value = guideHash();
  mountGuide();
}

function toggleGuide(force) {
  cfg.guide.open = typeof force === 'boolean' ? force : !cfg.guide.open;
  applyGuide();
  save();
}

function setGuideSection(hash) {
  cfg.guide.url = `${GUIDE_BASE}${hash}`;
  if (guideView) { try { guideView.loadURL(cfg.guide.url); } catch { /* ignora */ } }
  save();
}

function zoomGuide(delta) {
  cfg.guide.zoom = delta === 0 ? 1 : clamp(round2(cfg.guide.zoom + delta), ZOOM_MIN, ZOOM_MAX);
  applyGuideZoom();
  save();
}

function bindResizer() {
  const rz = $('resizer');
  const shield = $('drag-shield');

  rz.addEventListener('mousedown', (ev) => {
    ev.preventDefault();
    const startX = ev.clientX;
    const startW = cfg.guide.width;
    rz.classList.add('dragging');
    shield.classList.remove('hidden');

    const onMove = (e) => {
      const max = Math.max(300, window.innerWidth - 420);
      cfg.guide.width = Math.round(clamp(startW + (startX - e.clientX), 260, max));
      $('guide').style.width = `${cfg.guide.width}px`;
      scheduleFit();
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      rz.classList.remove('dragging');
      shield.classList.add('hidden');
      save();
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });
}


/* --------------------------- diagnostico -------------------------- */
/* Le a estrutura da pagina da conta e do guia, para montar a integracao
   automatica depois. Nao envia nada para lugar nenhum: so grava um arquivo. */

const DIAG_GAME = [
  '(() => {',
  '  const segredo = /token|auth|jwt|sess|senha|pass|secret|cookie|apikey/i;',
  '  const ls = {};',
  '  try {',
  '    for (let i = 0; i < localStorage.length; i++) {',
  '      const k = localStorage.key(i);',
  '      if (segredo.test(k)) { ls[k] = "[omitido]"; continue; }',
  '      const v = localStorage.getItem(k) || "";',
  '      ls[k] = v.length > 1500 ? v.slice(0, 1500) + "...[+" + (v.length - 1500) + "]" : v;',
  '    }',
  '  } catch (e) { ls.erro = String(e); }',
  '  const caminho = (el) => {',
  '    const partes = []; let e = el; let d = 0;',
  '    while (e && e.nodeType === 1 && d < 6) {',
  '      let t = e.tagName.toLowerCase();',
  '      if (e.id) { partes.unshift(t + "#" + e.id); break; }',
  '      const c = typeof e.className === "string" ? e.className.trim().split(/\\s+/).slice(0, 3).join(".") : "";',
  '      if (c) t += "." + c;',
  '      partes.unshift(t); e = e.parentElement; d++;',
  '    }',
  '    return partes.join(" > ");',
  '  };',
  '  const rx = /(n[ií]vel|n[ií]v\\.|\\blv\\b|level|treinador|trainer|\\bxp\\b|hp|batalha)/i;',
  '  const achados = [];',
  '  document.querySelectorAll("body *").forEach((el) => {',
  '    if (achados.length > 80 || el.children.length) return;',
  '    const t = (el.textContent || "").trim();',
  '    if (!t || t.length > 60) return;',
  '    if (rx.test(t)) achados.push({ texto: t, caminho: caminho(el) });',
  '  });',
  '  const imgs = [...document.querySelectorAll("img")].slice(0, 25).map((i) => ({',
  '    alt: i.alt || "", src: (i.src || "").slice(-80), caminho: caminho(i),',
  '  }));',
  '  return {',
  '    url: location.href, titulo: document.title,',
  '    localStorage: ls, candidatos: achados, imagens: imgs,',
  '    textoVisivel: (document.body.innerText || "").slice(0, 5000),',
  '  };',
  '})()',
].join('\n');

const DIAG_GUIDE = [
  '(() => {',
  '  const campos = [...document.querySelectorAll("input,select,textarea,button")]',
  '    .slice(0, 100).map((el) => ({',
  '      tag: el.tagName.toLowerCase(),',
  '      tipo: el.type || "",',
  '      id: el.id || "",',
  '      nome: el.name || "",',
  '      placeholder: el.placeholder || "",',
  '      aria: el.getAttribute("aria-label") || "",',
  '      classe: typeof el.className === "string" ? el.className.slice(0, 80) : "",',
  '      texto: (el.textContent || "").trim().slice(0, 40),',
  '      opcoes: el.tagName === "SELECT"',
  '        ? [...el.options].slice(0, 15).map((o) => o.value + " | " + o.text)',
  '        : undefined,',
  '    }));',
  '  return {',
  '    url: location.href, titulo: document.title, campos,',
  '    textoVisivel: (document.body.innerText || "").slice(0, 4000),',
  '  };',
  '})()',
].join('\n');

async function renderExtensoes() {
  const alvo = $('ext-status');
  let lista = [];
  try { lista = await window.deck.extList(); } catch { lista = []; }

  if (!lista.length) {
    alvo.textContent = 'Nenhuma extensao na pasta. Cada extensao vai numa pasta propria.';
    return;
  }

  const porNome = new Map();
  for (const r of lista) {
    const chave = r.nome + (r.versao ? ` v${r.versao}` : '');
    const atual = porNome.get(chave) || { ok: 0, erro: null };
    if (r.ok) atual.ok += 1; else atual.erro = r.erro;
    porNome.set(chave, atual);
  }

  alvo.innerHTML = [...porNome.entries()].map(([nome, d]) => (
    d.ok
      ? `<div>&#10003; ${escapeHtml(nome)} — carregada em ${d.ok} de 4 contas</div>`
      : `<div>&#10007; ${escapeHtml(nome)} — ${escapeHtml(d.erro || 'falhou')}</div>`
  )).join('');
}

/* Mostra na ajuda se a placa de video esta acelerando. Sem aceleracao, o
   Chromium rasteriza na CPU: o modo "tamanho original" fica caro e o jogo
   pode travar. */
async function renderVideo() {
  const alvo = $('help-gpu');
  if (!alvo) return;
  let st = null;
  try { st = await window.deck.gpuStatus(); } catch { /* versao antiga */ }
  if (!st) { alvo.textContent = ''; return; }
  alvo.textContent = st.acelerado
    ? 'Aceleracao de video: ligada (a placa desenha o jogo).'
    : 'Aceleracao de video: DESLIGADA - o Chromium esta desenhando na CPU ('
      + st.rasterizacao + '). Isso deixa o jogo pesado, ainda mais com "Tamanho'
      + ' original" ligado. Atualizar o driver de video costuma resolver.';
}

async function runDiagnostics() {
  const i = activeSlot();
  const saida = { geradoEm: new Date().toISOString(), video: null, jogo: null, guia: null };

  // Aceleracao de video: sem ela o Chromium desenha na CPU e o modo "tamanho
  // original" custa bem mais caro.
  try { saida.video = await window.deck.gpuStatus(); } catch { saida.video = null; }

  if (i >= 0 && views[i]) {
    try { saida.jogo = await views[i].executeJavaScript(DIAG_GAME); } catch (e) { saida.jogo = { erro: String(e) }; }
    saida.jogo = saida.jogo || {};
    saida.jogo.conta = cfg.slots[i].name;
  } else {
    saida.jogo = { erro: 'Nenhuma conta ligada no momento.' };
  }

  if (guideView) {
    try { saida.guia = await guideView.executeJavaScript(DIAG_GUIDE); } catch (e) { saida.guia = { erro: String(e) }; }
  } else {
    saida.guia = { erro: 'O painel do guia estava fechado (Ctrl+H abre).' };
  }

  const arquivo = await window.deck.diagSave(saida);
  await openModal({
    title: 'Diagnostico salvo',
    note: `Arquivo: ${arquivo} — abri a pasta para voce. Confira o conteudo e me envie.`,
    okLabel: 'Ok',
    inputVisible: false,
  });
}

/* ------------------------------ utils ----------------------------- */

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { window.deck.setConfig(cfg); }, 350);
}

function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
function round2(v) { return Math.round(v * 100) / 100; }

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}
