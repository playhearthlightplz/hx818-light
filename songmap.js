"use strict";
/* Song map: reads a whole song file BEFORE the lights need it and works out
   - the tempo and every beat (dynamic-programming beat tracker, after Ellis 2007), plus the "1" of each bar
   - how the energy rises and falls, where each part of the song starts, build-ups, drops, breakdowns
   - the overall feel of the song (Hype, Chill, Dark, Bright, Groovy)
   During playback the light show reads this map at audio.currentTime, so it knows what is coming. */

const SONGMAPS = new Map(); // track key -> map (or a pending Promise)

/* ── Reading songs quickly ──
   Hard drives get many times slower when two files are read at once, so every song goes through one line:
   one file at a time, in small pieces, and a song you just pressed play on goes to the front. */
const DISK = { busy: false, wait: [] };
function diskTurn(urgent) { return new Promise(r => { if (!DISK.busy) { DISK.busy = true; return r(); } urgent ? DISK.wait.splice(DISK.wait.filter(w => w.urgent).length, 0, { r, urgent }) : DISK.wait.push({ r }); }); }
function diskDone() { const n = DISK.wait.shift(); if (n) n.r(); else DISK.busy = false; }
async function readFile(file, urgent) {
  const out = new Uint8Array(file.size), STEP = 8 << 20;
  for (let o = 0; o < file.size; o += STEP) { await diskTurn(urgent && urgent()); try { out.set(new Uint8Array(await file.slice(o, o + STEP).arrayBuffer()), o); } finally { diskDone(); } }
  return out.buffer;
}
// background workers do the math
const POOL = { ws: [], max: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) >> 1)), jobs: new Map(), queue: [], id: 0, dead: false };
function poolRun(msg, transfer, urgent) {
  return new Promise((res, rej) => { const j = { msg, transfer, res, rej }; urgent ? POOL.queue.unshift(j) : POOL.queue.push(j); poolNext(); });
}
function poolNext() {
  while (POOL.queue.length) {
    let w = POOL.ws.find(x => !x.job);
    if (!w) { if (POOL.ws.length >= POOL.max) return; w = { w: new Worker("songcore.js"), job: null }; POOL.ws.push(w);
      w.w.onmessage = e => { const j = w.job; w.job = null; e.data.error ? j.rej(new Error(e.data.error)) : j.res(e.data); poolNext(); };
      w.w.onerror = e => { const j = w.job; POOL.ws.splice(POOL.ws.indexOf(w), 1); w.w.terminate(); w.job = null; if (j) j.rej(new Error("song reader stopped: " + (e.message || "couldn't start"))); poolNext(); }; }
    const j = POOL.queue.shift(); w.job = j; w.w.postMessage(j.msg, j.transfer);
  }
}
async function analyzeBytes(ab, depth = 4, urgent = false) { // uses up ab
  const r = await poolRun({ ab, depth }, [ab], urgent); if (r.map) return r.map;
  // mp3, m4a, ogg…: only the browser can open these, then a worker does the rest
  const buf = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(r.ab), n = buf.numberOfChannels, mono = new Float32Array(buf.length);
  for (let c = 0; c < n; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) mono[i] += d[i] / n; }
  return (await poolRun({ mono, sr: buf.sampleRate, depth }, [mono.buffer], urgent)).map;
}
async function analyzeSong(file, depth = 4, urgent) { return analyzeBytes(await readFile(file, urgent), depth, !!(urgent && urgent())); }
function songKey(t) { return t.album.key + "/" + t.name; }
// ── Song memory: every play re-maps the song a level deeper and keeps what it learned while listening ──
const MEM_LEVELS = ["", "tempo, beats, parts & drops", "+ drum pattern & fills", "+ repeated parts & big moments", "+ fine-tuned beat timing & learned accents"];
async function loadMem(k) { try { return (await idbGet("mem:" + k)) || { plays: 0, offsetMs: 0, kickHits: [], lock: 0 }; } catch { return { plays: 0, offsetMs: 0, kickHits: [], lock: 0 }; } }
const MAP_VERSION = 5; // bump when the analysis changes, so old stored maps are redone
async function storeMap(m) { const { mem, learn, kickSeen, fillSet, hlSet, cues, bfx, dir, autoPlan, saved, ...plain } = m; plain.v = MAP_VERSION; try { await idbSet("map:" + m.key, plain); } catch { } }
// A ready-made file of song maps (lumen-maps.gz): in the music folder it loads by itself, or use Import
async function importMaps(file) {
  const d = JSON.parse(await new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))).text());
  if (!d || d.v !== MAP_VERSION || !d.maps) throw new Error("made for a different version");
  const ks = Object.keys(d.maps), db = await idb();
  await new Promise((r, j) => { const tx = db.transaction("kv", "readwrite"), st = tx.objectStore("kv"); for (const k of ks) st.put({ ...d.maps[k], key: k, v: d.v }, "map:" + k); tx.oncomplete = r; tx.onerror = tx.onabort = () => j(tx.error || new Error("couldn't save")); });
  return ks.length;
}
async function getSongMap(t) {
  const k = songKey(t); if (SONGMAPS.has(k)) return SONGMAPS.get(k);
  const p = (async () => {
    const mem = await loadMem(k), want = 4; // full detail from the very first play, so a song's file is only ever read once
    let m = null; try { const st = await idbGet("map:" + k); if (st && st.v === MAP_VERSION && st.depth >= want) m = st; } catch { }
    if (!m) { m = await analyzeSong(await t.get(), want, () => queue[cur] === t); m.key = k; storeMap(m); }
    m.key = k; m.mem = mem; m.learn = { offs: [], hits: 0, near: 0 };
    const g = (t.album && t.album.genre) || ""; m.heardFeel ||= m.feel; m.feel = m.heardFeel;
    if (/lo-?fi|ambient|sleep|chillhop/i.test(g)) { // calm genres: no blackouts, lightning or crossing build-ups, however loud the mix gets
      m.feel = "Chill"; m.calm = true; m.drops = []; if (m.rolls) m.rolls = []; m.highlights = []; m.fills = []; m.sections.forEach(x => { if (/Drop|Build|Peak/.test(x.label)) x.label = "Groove"; });
    } else if (/edm|hype|dubstep|house|techno/i.test(g) && m.feel === "Chill") m.feel = "Groovy";
    m.genreFam = /synthwave|retro/i.test(g) ? "cool" : /holiday|christmas/i.test(g) ? "warm" : /chiptune|8.?bit/i.test(g) ? "green" : null;
    try { m.cues = choreograph(m); m.bfx = beatScript(m); } catch (e) { m.cues = null; m.bfx = null; }
    if (mem.syncMs) { const d = mem.syncMs / 1000; m.beats = m.beats.map(t => t + d); m.drops = m.drops.map(t => t + d); m.sections.forEach(x => { x.start += d; x.end += d; }); m.learn.appliedMs = mem.syncMs; } // timing learned on earlier plays
    if (mem.kickHits && mem.kickHits.length) m.learnedKick = mem.kickHits.map(c => c / Math.max(1, mem.plays)); // how often each beat really had a kick
    SONGMAPS.set(k, m); return m;
  })();
  SONGMAPS.set(k, p); try { return await p; } catch (e) { SONGMAPS.delete(k); throw e; }
}
// after a play: count it, fold in the timing it measured, and forget the cached map so the next play maps deeper
async function saveSongMemory(m, playedFrac) {
  if (!m || !m.mem || m.saved || playedFrac < .4) return; m.saved = true;
  const mem = m.mem, L = m.learn;
  mem.plays++;
  if (m.kickSeen) { mem.kickHits = mem.kickHits || []; m.kickSeen.forEach((v, i) => mem.kickHits[i] = (mem.kickHits[i] || 0) + v); }
  if (L.appliedMs != null) mem.syncMs = Math.round(L.appliedMs); // remember this song's timing fix
  mem.lastPlayed = Date.now();
  try { await idbSet("mem:" + m.key, mem); } catch { }
  SONGMAPS.delete(m.key);
}
// lookups at playback time
function mapSectionAt(m, tt) { for (const s of m.sections) if (tt >= s.start && tt < s.end) return s; return m.sections[m.sections.length - 1]; }
function mapBeatIndex(m, tt) { let lo = 0, hi = m.beats.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (m.beats[mid] <= tt) lo = mid + 1; else hi = mid; } return lo; } // first beat after tt
