'use strict';

/* Janela de uma conta so, com a mesma sessao isolada do deck. */

const params = new URLSearchParams(location.search);
const partition = params.get('partition') || 'persist:conta1';
const url = params.get('url') || 'https://pokeidle.io/app';
const name = params.get('name') || 'Conta';
let zoom = Number(params.get('zoom')) || 1;
let muted = params.get('muted') === '1';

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

  const wv = document.createElement('webview');
  wv.setAttribute('partition', partition);
  wv.setAttribute('src', url);
  wv.setAttribute('allowpopups', '');
  wv.setAttribute('webpreferences', 'backgroundThrottling=no');
  bodyEl.appendChild(wv);

  const apply = () => {
    try { wv.setZoomFactor(zoom); } catch { /* ainda nao pronto */ }
    try { wv.setAudioMuted(muted); } catch { /* ainda nao pronto */ }
    $('zoom').textContent = `${Math.round(zoom * 100)}%`;
    $('mute').innerHTML = muted ? '&#128263;' : '&#128266;';
    $('mute').classList.toggle('on', !muted);
  };

  wv.addEventListener('dom-ready', () => {
    try { window.deck.registerGuest(wv.getWebContentsId()); } catch { /* ignora */ }
    apply();
  });

  $('reload').addEventListener('click', () => wv.reload());
  $('mute').addEventListener('click', () => { muted = !muted; apply(); });
  $('zoom').addEventListener('click', () => { zoom = 1; apply(); });
  $('zoom-in').addEventListener('click', () => { zoom = Math.min(1.6, Math.round((zoom + 0.1) * 100) / 100); apply(); });
  $('zoom-out').addEventListener('click', () => { zoom = Math.max(0.4, Math.round((zoom - 0.1) * 100) / 100); apply(); });

  window.deck.onShortcut((combo) => {
    if (combo.action === 'reload') wv.reload();
    if (combo.action === 'mute') { muted = !muted; apply(); }
    if (combo.action === 'zoom-in') { zoom = Math.min(1.6, zoom + 0.1); apply(); }
    if (combo.action === 'zoom-out') { zoom = Math.max(0.4, zoom - 0.1); apply(); }
    if (combo.action === 'zoom-reset') { zoom = 1; apply(); }
  });

  apply();
});
