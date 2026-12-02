'use strict';

/* Leitor de zip usado para instalar extensoes a partir de .xpi, .crx ou .zip.
   Sem dependencias: o .xpi e um zip comum e o .crx e um zip com cabecalho. */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function tirarCabecalhoCrx(buf) {
  if (buf.length < 16 || buf.toString('latin1', 0, 4) !== 'Cr24') return buf;
  const versao = buf.readUInt32LE(4);
  if (versao === 2) {
    const chave = buf.readUInt32LE(8);
    const assinatura = buf.readUInt32LE(12);
    return buf.subarray(16 + chave + assinatura);
  }
  const tamanho = buf.readUInt32LE(8); // CRX3
  return buf.subarray(12 + tamanho);
}

function acharEocd(buf) {
  const minimo = Math.max(0, buf.length - 66000);
  for (let i = buf.length - 22; i >= minimo; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function caminhoSeguro(destino, nome) {
  const limpo = nome.replace(/\\/g, '/').replace(/^(\.\.\/|\/)+/, '');
  if (!limpo || limpo.split('/').includes('..')) return null;
  const alvo = path.resolve(destino, limpo);
  const raiz = path.resolve(destino);
  if (alvo !== raiz && !alvo.startsWith(raiz + path.sep)) return null;
  return alvo;
}

function extrairZip(buf, destino) {
  const eocd = acharEocd(buf);
  if (eocd < 0) throw new Error('O arquivo nao parece um zip (.xpi, .crx ou .zip).');

  const total = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  let escritos = 0;

  for (let i = 0; i < total; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;

    const metodo = buf.readUInt16LE(p + 10);
    const tamComprimido = buf.readUInt32LE(p + 20);
    const nomeLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const comentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const nome = buf.toString('utf8', p + 46, p + 46 + nomeLen);
    p += 46 + nomeLen + extraLen + comentLen;

    const alvo = caminhoSeguro(destino, nome);
    if (!alvo) continue;

    if (nome.endsWith('/')) { fs.mkdirSync(alvo, { recursive: true }); continue; }
    if (buf.readUInt32LE(offset) !== 0x04034b50) continue;

    const lNome = buf.readUInt16LE(offset + 26);
    const lExtra = buf.readUInt16LE(offset + 28);
    const inicio = offset + 30 + lNome + lExtra;
    const dados = buf.subarray(inicio, inicio + tamComprimido);

    let saida;
    if (metodo === 0) saida = dados;
    else if (metodo === 8) saida = zlib.inflateRawSync(dados);
    else continue; // metodo nao suportado

    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.writeFileSync(alvo, saida);
    escritos += 1;
  }

  return escritos;
}

module.exports = { tirarCabecalhoCrx, extrairZip };
