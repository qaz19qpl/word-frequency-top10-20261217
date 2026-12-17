// Fastest Top-10 Word Frequency Sprint (Node 22, plain JS in a .ts file).
//
// Strategy: one pass over the raw bytes with a custom open-addressing hash
// table. Each distinct word is stored once as (offset, length) into the
// input buffer, so repeated words never allocate a string; only the final
// top 10 words are decoded. The hash is accumulated while scanning a word,
// and equality is checked byte-by-byte against the first occurrence.

import fs from 'node:fs';
import path from 'node:path';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// Byte classification: letters are word bytes, everything else separates.
const isLetter = new Uint8Array(256);
for (let c = 97; c <= 122; c++) isLetter[c] = 1; // a-z
for (let c = 65; c <= 90; c++) isLetter[c] = 1; // A-Z (defensive; spec is lowercase)

// Lexicographic compare of two words inside buf: -1, 0 or 1.
function compareWords(buf, aStart, aLen, bStart, bLen) {
  const n = aLen < bLen ? aLen : bLen;
  for (let i = 0; i < n; i++) {
    const d = buf[aStart + i] - buf[bStart + i];
    if (d !== 0) return d;
  }
  return aLen - bLen;
}

function top10(buf) {
  const len = buf.length;
  if (len === 0) return '';

  // Table capacity: start modest (typical vocabularies are a few thousand
  // words, so a huge table would just cost zeroing time) and double with a
  // rehash whenever the load factor would pass 1/2, so inputs with hundreds
  // of thousands of distinct words stay fast too.
  let cap = 1024;
  while (cap < len / 48) cap <<= 1;
  let mask = cap - 1;
  let hashes = new Int32Array(cap); // 0 = empty slot (stored hashes are forced odd/nonzero)
  let starts = new Int32Array(cap);
  let lens = new Int32Array(cap);
  let counts = new Int32Array(cap);
  let occupied = []; // slot indices of distinct words, for the final scan

  function grow() {
    const oldHashes = hashes, oldStarts = starts, oldLens = lens, oldCounts = counts, oldOccupied = occupied;
    cap <<= 1;
    mask = cap - 1;
    hashes = new Int32Array(cap);
    starts = new Int32Array(cap);
    lens = new Int32Array(cap);
    counts = new Int32Array(cap);
    occupied = [];
    for (let k = 0; k < oldOccupied.length; k++) {
      const old = oldOccupied[k];
      let slot = oldHashes[old] & mask;
      while (hashes[slot] !== 0) slot = (slot + 1) & mask;
      hashes[slot] = oldHashes[old];
      starts[slot] = oldStarts[old];
      lens[slot] = oldLens[old];
      counts[slot] = oldCounts[old];
      occupied.push(slot);
    }
  }

  let i = 0;
  while (i < len) {
    if (!isLetter[buf[i]]) {
      i++;
      continue;
    }
    const start = i;
    let h = 5381;
    while (i < len && isLetter[buf[i]]) {
      h = (Math.imul(h, 33) ^ buf[i]) | 0;
      i++;
    }
    const wlen = i - start;
    // Final mix so the low bits (used for the slot) are well spread.
    let x = h ^ (h >>> 16);
    x = Math.imul(x, 0x45d9f3b);
    x ^= x >>> 16;
    const stored = x | 1; // never 0, so 0 marks an empty slot
    let slot = stored & mask;
    for (;;) {
      const sh = hashes[slot];
      if (sh === 0) {
        if ((occupied.length + 1) * 2 > cap) {
          grow();
          slot = stored & mask;
          while (hashes[slot] !== 0) slot = (slot + 1) & mask;
        }
        hashes[slot] = stored;
        starts[slot] = start;
        lens[slot] = wlen;
        counts[slot] = 1;
        occupied.push(slot);
        break;
      }
      if (sh === stored && lens[slot] === wlen) {
        const s = starts[slot];
        let same = true;
        for (let j = 0; j < wlen; j++) {
          if (buf[s + j] !== buf[start + j]) {
            same = false;
            break;
          }
        }
        if (same) {
          counts[slot]++;
          break;
        }
      }
      slot = (slot + 1) & mask;
    }
  }

  // Select the top 10: count descending, then word ascending. Keep a small
  // sorted list; most candidates are rejected by one count comparison
  // against the current 10th place (lexicographic check only on a tie).
  const top = []; // slot indices, best first
  for (let k = 0; k < occupied.length; k++) {
    const slot = occupied[k];
    const c = counts[slot];
    if (top.length === 10) {
      const worst = top[9];
      const wc = counts[worst];
      if (c < wc) continue;
      if (c === wc && compareWords(buf, starts[slot], lens[slot], starts[worst], lens[worst]) > 0) continue;
    }
    // Insertion position: after every entry that ranks strictly before.
    let pos = top.length;
    while (pos > 0) {
      const other = top[pos - 1];
      const oc = counts[other];
      if (oc > c) break;
      if (oc === c && compareWords(buf, starts[other], lens[other], starts[slot], lens[slot]) < 0) break;
      pos--;
    }
    top.splice(pos, 0, slot);
    if (top.length > 10) top.length = 10;
  }

  let out = '';
  for (let k = 0; k < top.length; k++) {
    const slot = top[k];
    out += buf.toString('ascii', starts[slot], starts[slot] + lens[slot]) + ' ' + counts[slot] + '\n';
  }
  return out;
}

fs.mkdirSync(outDir, { recursive: true });
for (const name of fs.readdirSync(inDir)) {
  if (!name.endsWith('.in')) continue;
  const buf = fs.readFileSync(path.join(inDir, name));
  fs.writeFileSync(path.join(outDir, name.slice(0, -3) + '.out'), top10(buf));
}
