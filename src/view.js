'use strict';

/* Janela de uma conta so, com a mesma sessao isolada do deck. */

const params = new URLSearchParams(location.search);
const partition = params.get('partition') || 'persist:conta1';
const url = params.get('url') || 'https://pokeidle.io/app';
const name = params.get('name') || 'Conta';
let zoom = Number(params.get('zoom')) || 1;
let muted = params.get('muted') === '1';

// Viewport virtual: mesma ideia do deck (ver nota em renderer.js). O webview fica
// com o tamanho real da janela e o zoom e calculado para o jogo enxergar fw px
// de largura, para nao cair no layout estreito.
let fit = params.get('fit') !== '0';
const fw = Number(params.get('fw')) || 1300;

const $ = (id) => document.getElementById(id);

window.addEventListener('DOMContentLoaded', () => {
  $('title').textContent = name;
  document.title = `${name} - PokeDeck`;

  const stage = $('stage');
  stage.style.gridTemplateColumns = '1fr';
  stage.style.gridTemplateRows = '1fr';

  const card = document.createElement('section');
  card.className = 'slot';
  const bodyEl = document.createElement('div');
  bodyEl.className = 'slot-body';
  card.appendChild(bodyEl);
  stage.appendChild(card);

  const box = document.createElement('div');
  box.className = 'fit';
  bodyEl.appendChild(box);

  const wv = document.createElement('webview');
  wv.setAttribute('partition', partition);
  wv.setAttribute('src', url);
  wv.setAttribute('allowpopups', '');
  wv.setAttribute('webpreferences', 'backgroundThrottling=no');
  box.appendChild(wv);

  const fitZoom = () => {
    const bw = bodyEl.clientWidth;
    if (!fit || bw < 2) return zoom;
    // Para baixo: zoom menor = viewport maior, entao nunca cai abaixo de fw
    // (o jogo troca para o layout estreito em 1280 px).
    const z = (bw / fw) * zoom;
    return Math.min(5, Math.max(0.25, Math.floor(z * 1000) / 1000));
  };

  const apply = () => {
    try { wv.setZoomFactor(fitZoom()); } catch { /* ainda nao pronto */ }
    try { wv.setAudioMuted(muted); } catch { /* ainda nao pronto */ }
    $('zoom').textContent = `${Math.round(zoom * 100)}%`;
    $('mute').innerHTML = muted ? '&#128263;' : '&#128266;';
    $('mute').classList.toggle('on', !muted);
    $('fit').classList.toggle('on', fit);
  };

  wv.addEventListener('dom-ready', () => {
    try { window.deck.registerGuest(wv.getWebContentsId()); } catch { /* ignora */ }
    apply();
  });

  window.addEventListener('resize', apply);
  if (window.ResizeObserver) new ResizeObserver(apply).observe(bodyEl);

  $('reload').addEventListener('click', () => wv.reload());
  $('mute').addEventListener('click', () => { muted = !muted; apply(); });
  $('fit').addEventListener('click', () => { fit = !fit; apply(); });
  $('zoom').addEventListener('click', () => { zoom = 1; apply(); });
  $('zoom-in').addEventListener('click', () => { zoom = Math.min(1.6, Math.round((zoom + 0.1) * 100) / 100); apply(); });
  $('zoom-out').addEventListener('click', () => { zoom = Math.max(0.4, Math.round((zoom - 0.1) * 100) / 100); apply(); });

  window.deck.onShortcut((combo) => {
    if (combo.action === 'reload') wv.reload();
    if (combo.action === 'mute') { muted = !muted; apply(); }
    if (combo.action === 'fit') { fit = !fit; apply(); }
    if (combo.action === 'zoom-in') { zoom = Math.min(1.6, Math.round((zoom + 0.1) * 100) / 100); apply(); }
    if (combo.action === 'zoom-out') { zoom = Math.max(0.4, Math.round((zoom - 0.1) * 100) / 100); apply(); }
    if (combo.action === 'zoom-reset') { zoom = 1; apply(); }
  });

  apply();
});
