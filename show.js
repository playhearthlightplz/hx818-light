"use strict";
/* The Director: plays a song like a lighting crew that has heard it before.
   It reads the song map's notes (every kick, snare, hat, synth note, chord, drum roll and sudden stop) at the exact
   moment being heard, so hits between the beats land too. Same song = same show, every time. */

const DLV = new Uint8Array(128); [..."0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_"].forEach((c, i) => DLV[c.charCodeAt(0)] = i);
const CHORD_N = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const DIR = { m: null, tt: 0, lit: [], who: "", kickN: 0, snN: 0 };
const FORMS = { unison: "all together", answer: "kick and snare trade", chase: "running", swap: "color swap", wave: "wave" };

// everything the show needs, worked out once per song
function dirPrep(m) {
  const un = l => ({ t: l.t, s: Float32Array.from(l.s, c => DLV[c.charCodeAt(0)] / 63), i: -1 });
  const d = { k: un(m.kicks), s: un(m.snares), h: un(m.hats), n: un(m.notes), chord: [], order: new Map() };
  // each chord gets its own place in the palette, in the order the song introduces them
  for (const c of m.chords) { const v = DLV[c.charCodeAt(0)]; if (!d.order.has(v)) d.order.set(v, d.order.size); d.chord.push(v); }
  const rollMs = m.rolls.reduce((s, r) => s + r[1] - r[0], 0); d.rolls = rollMs > m.dur * 120 ? [] : m.rolls; // fast drums all song long are the groove, not a special moment
  d.stops = m.stops.filter(s => s[0] > 4000 && s[1] < m.dur * 1000 - 5000);
  // formation per section: repeated parts get the same one back
  const rnd = seeded("dir" + m.key), pools = { hot: ["chase", "answer", "swap", "unison"], mid: ["answer", "wave", "swap", "chase"], soft: ["wave", "unison"] }, got = new Map();
  d.form = m.sections.map((s, i) => { const kind = /Drop|Peak/.test(s.label) ? "hot" : /Groove/.test(s.label) ? "mid" : "soft", key = kind + (s.theme ?? i); if (!got.has(key)) { const p = pools[kind], o = Math.floor(rnd() * p.length); got.set(key, [p[o], p[(o + 1) % p.length]]); } return got.get(key); });
  d.chill = !!m.calm; return d; // only lofi, ambient and sleep music play gently
}
// latest event at or before time t (ms); remembers where it was
function seekEv(l, t) { let i = l.i; if (i >= l.t.length || i >= 0 && l.t[i] > t) i = -1; if (i < 0 || (l.t[i + 40] ?? 1e12) <= t) { let lo = 0, hi = l.t.length; while (lo < hi) { const m = lo + hi >> 1; if (l.t[m] <= t) lo = m + 1; else hi = m; } i = lo - 1; } else while (i + 1 < l.t.length && l.t[i + 1] <= t) i++; l.i = i; return i; }
const peekEv = (l, t) => seekEv({ t: l.t, i: l.i }, t); // same, without moving the shared marker
const curveAt = (c, t) => { const x = t / 50, i = Math.floor(x), f = x - i, a = DLV[c.charCodeAt(i)] || 0, b = DLV[c.charCodeAt(i + 1)] || a; return i < 0 ? 0 : (a + (b - a) * f) / 63; };
const inSpan = (list, t) => list.find(r => t >= r[0] && t < r[1]);
// how bright a hit still is: full for "hold" (so slow lights catch it), then a natural fade
const glowOf = (l, i, t, tau, hold) => i < 0 ? 0 : (a => l.s[i] * (a < hold ? 1 : Math.exp(-(a - hold) / tau)))(t - l.t[i]);

function dirRead(now) {
  const m = S.map; if (!m || !m.kicks) return null; const d = m.dir ||= dirPrep(m), D = DIR;
  D.m = m; D.d = d; D.now = now; let t = dirNow(); D.next = nextHit(t); if (D.next - t < 14) { t = D.next + .5; D.next = nextHit(t); } D.t = t; // a hit is due any moment: this frame IS the hit
  D.ki = seekEv(d.k, t); D.si = seekEv(d.s, t); D.hi = seekEv(d.h, t); D.ni = seekEv(d.n, t);
  D.loud = curveAt(m.loudC, t); D.bass = curveAt(m.bassC, t); D.lead = curveAt(m.leadC, t);
  D.beat = Math.max(0, SONG.bi - 1); D.per = 60000 / m.bpm; D.phase = clamp((songNow() - (m.beats[D.beat] || 0)) * 1000 / D.per, 0, 1);
  D.cue = S.cue || {}; D.part = D.cue.part || "Groove"; D.hot = /Drop|Peak/.test(D.part); D.soft = /Breakdown|Intro|Outro/.test(D.part); D.build = D.part === "Build-up" ? D.cue.prog || 0 : 0;
  const si = Math.max(0, m.sections.indexOf(mapSectionAt(m, songNow()))), f = d.form[si] || ["unison", "wave"]; D.form = f[(Math.max(0, S.barN || 0) >> 3) % 2];
  const four = D.per * 4; D.drums = clamp(((d.k.t[D.ki - 2] ?? -1e9) > t - four ? .5 : 0) + ((d.s.t[D.si - 1] ?? -1e9) > t - four ? .5 : 0)); // are the drums playing right now?
  D.stop = inSpan(d.stops, t); D.roll = !d.chill && inSpan(d.rolls, t);
  D.back = d.stops.find(s => t >= s[1] && t < s[1] + 260); // the slam when the music comes back
  D.pre = S.toDrop > 0 && S.toDrop * 1000 < D.per * .9;
  // colors: the chord picks the color, the part of the song picks the palette; glide to a new chord instead of jumping
  const pal = $("palette").value === "auto" ? (S.drop || now - S.lastDrop < 8000 && D.hot ? RAINBOW7 : D.cue.colors || curPal()) : curPal();
  const step = D.hot ? D.ki + 1 : D.build ? D.beat : 0, ci = (d.order.get(d.chord[D.beat]) || 0) + step, n = pal.length;
  const c1 = pal[ci % n], c2 = pal[(ci + Math.max(1, n >> 1)) % n], g = D.hot ? .6 : D.soft ? .07 : .2;
  D.c1 = mix(D.c1 || c1, c1, g); D.c2 = mix(D.c2 || c2, c2, g); D.pal = pal;
  return D;
}
// ── Landing hits on time ──
// The next hit is known in advance. Just before it, slow lights stop taking small color changes, so their line is free,
// and an extra frame runs at the exact moment of the hit instead of up to 30 ms later.
const dirOn = () => style === "director" && driver && driver.id === "sync" && DIR.m && DIR.m === S.map;
function nextHit(t) {
  const d = DIR.d; let best = 1e12;
  for (const l of [d.k, d.s]) for (let i = peekEv(l, t) + 1; i < l.t.length && l.t[i] < best; i++) if (l.s[i] > .4) { best = l.t[i]; break; }
  for (const s of d.stops) for (const e of s) if (e > t && e < best) best = e;
  return best;
}
const dirNow = () => songNow() * 1000 - 10 - // hits run on their own exact frame, so they need less of a head start
  ((DIR.m.learn && DIR.m.learn.appliedMs) || 0);
let armed = 0;
function dirArm() {
  if (!DIR.d || DIR.m !== S.map) return; const t = dirNow(), h = nextHit(t);
  if (h - t < 34 && h - t > 13 && h !== armed) { armed = h; CLOCK.after(Math.max(0, h - t - 4), () => { if (dirOn() && !audio.paused) tick(true); }); }
}
function keepClear(l) {
  if (!dirOn() || DIR.stop || DIR.roll || DIR.pre || PAD.was) return false;
  const gap = DIR.next - DIR.t; if (!(gap > 0 && gap < clamp(l.lat || 60, 30, 130) + 12)) return false;
  l.color = null; return true; // also drop a small change that was still waiting its turn
}
// what one light shows right now (i of n)
function dirLight(i, n, hold = 60) {
  const D = DIR, d = D.d, chill = d.chill; if (D.stop || D.pre) return BLACK;
  let t = D.t, own1 = 1, own2 = 1, c1 = D.c1, c2 = D.c2;
  if (n > 1) switch (D.form) {
    case "answer": if (i % 2) own1 = .4; else own2 = .4; break;                                   // one light plays the kick, the next one the snare
    case "swap": if ((Math.max(0, S.barN || 0) + i) % 2) [c1, c2] = [c2, c1]; break;               // opposite colors, trading places every bar
    case "wave": t -= i * 90; if (i % 2) c1 = mix(c1, c2, .55); break;                             // hits roll from light to light
    case "chase": { const step = Math.floor(D.beat * (D.hot ? 2 : 1) + (D.hot ? D.phase * 2 : 0)); if (step % n !== i) own1 = own2 = .3; break; } // one bright light runs around
  }
  const at = l => t === D.t ? (l === d.k ? D.ki : l === d.s ? D.si : l === d.h ? D.hi : D.ni) : peekEv(l, t), tau = D.per * (D.hot ? .26 : D.soft ? .7 : .36);
  const k = glowOf(d.k, at(d.k), t, tau, hold) * own1, s = glowOf(d.s, at(d.s), t, tau * .75, hold) * own2, h = glowOf(d.h, at(d.h), t, 60, hold * .7), z = glowOf(d.n, at(d.n), t, 110, hold);
  let c, v;
  if (D.soft) { // sing along: brightness breathes with the melody, chords glide
    v = .1 + .5 * D.lead + .15 * D.loud + .18 * z; v = Math.max(v * (1 - .35 * D.drums), k * (.15 + .5 * D.drums), s * .5 * D.drums) * (chill ? .85 : 1); c = mix(mix(c1, c2, i % 2 ? .5 : 0), WHITE, z * .2);
  } else if (D.build) { // pulses double, then double again, and the color burns out to white
    const p = D.build, rate = p < .5 ? 1 : p < .8 ? 2 : 4, ph = (D.phase * rate + (n > 1 && p > .8 ? i / n : 0)) % 1;
    v = (.15 + .5 * p) * (.35 + .65 * Math.exp(-ph * 2.6)) + .35 * p * p; c = mix(c1, WHITE, p * p * .75); v = Math.max(v, k * .9, s * .8);
  } else {
    const kk = chill ? k * .7 : k, ss = chill ? s * .5 : s;
    v = Math.max((D.hot ? .1 : .13) + (D.hot ? .22 : .3) * D.bass * (own1 < 1 ? .6 : 1), kk, ss * .95, z * (chill ? .3 : .6), h * (chill ? .15 : .3));
    c = ss > kk ? mix(c2, WHITE, chill ? 0 : D.hot ? .55 * ss : .25 * ss) : c1; // snares answer in the opposite color
    if (z > Math.max(kk, ss)) c = mix(c, LASER, z * .7);
    if (h > .3 && h > Math.max(kk, ss)) c = mix(c, WHITE, h * .3);
  }
  if (D.roll) { // drum roll: every hit flips the lights, brighter and brighter
    const li = Math.max(d.k.t[D.ki] || 0, d.s.t[D.si] || 0), nth = D.ki + D.si, p = (D.t - D.roll[0]) / Math.max(1, D.roll[1] - D.roll[0]);
    c = (nth + i) % 2 ? WHITE : c2; v = (.45 + .55 * p) * ((D.t - li) < 45 + hold * .5 ? 1 : .15);
  }
  if (D.back && !chill) { c = mix(WHITE, c1, (D.t - D.back[1]) / 260); v = 1; }
  if (S.lastDrop && !chill) { const a = D.now - S.lastDrop; if (a < 420) { c = mix(WHITE, c1, clamp((a - 140) / 280)); v = 1; } } // the slam on the drop
  const left = m => m.dur * 1000 - D.t, end = left(D.m); if (end < 6000) v *= clamp(end / 6000); // last seconds fade away
  // Show energy: calmer = flatter, bigger = deeper darks between hits
  const e = $("energy").value / 50; v = clamp(v); v = e <= 1 ? .35 * (1 - e) + v * (.65 + .35 * e) * (1 - .35 * (1 - e)) : Math.pow(v, 1 + (e - 1) * .8);
  return scale(c, v);
}
EXT.director = { n: "Director 🎬 NEW", d: "Every kick, snare, chord, roll and stop, like a real light show", map: true,
  fn: ({ now }) => { if (!dirRead(now)) return null; const c = dirLight(0, 1), v = Math.max(...c) / 255; dirInfo(); return [v > 0 ? c.map(x => x / v) : DIR.c1, v]; },
  per: (i, n) => { if (A.src === "music" && audio.paused || !DIR.m || DIR.m !== S.map) return null; const l = T()[i]; return scale(dirLight(i, n, clamp(l ? l.lat || 60 : 60, 45, 120)), $("maxB").value / 100); } };
STYLES.unshift({ id: "director", n: EXT.director.n, d: EXT.director.d });
if (!load("dirIntro", false)) { save("dirIntro", true); style = "director"; save("style2", style); } // the new show is on by default, once
renderStyles();

// what the Director is doing, in words
function dirInfo() {
  const D = DIR, v = D.d.chord[D.beat], ch = v == null ? "" : CHORD_N[v % 12] + (v > 11 ? "m" : "");
  const txt = D.stop ? "■ Stop!" : D.pre ? "…wait for it" : D.roll ? "🥁 Drum roll" : `${D.part} · ${n1() > 1 ? FORMS[D.form] : "solo"}${ch ? " · chord " + ch : ""}`;
  if (txt !== D.who) { D.who = txt; $("ruleNow").textContent = txt; }
}
const n1 = () => T().length;

// ── the wall light: its own moving modes keep running; brightness and direction follow the real drums ──
const DW = { lastS: -1, flipAt: 0, lastV: -9, surge: 0, paint: false };
const dirWallPaints = () => { const D = DIR; return style === "director" && D.m === S.map && S.map && S.map.kicks && !!(D.stop || D.pre || D.back || D.roll && D.roll[1] - D.roll[0] > 350); };
function dirWall(ls, now) {
  const D = DIR; if (!D.d || D.m !== S.map) return; const d = D.d, t = D.t - Math.max(0, LEAD.lag - lagOf(ls[0]) - 10), // answers faster than the slowest light: wait for it
    ki = peekEv(d.k, t), si = peekEv(d.s, t), hold = clamp(ls[0].lat || 60, 45, 120), tau = D.per * (D.hot ? .3 : .45), chill = d.chill;
  const k = glowOf(d.k, ki, t, tau, hold), s = glowOf(d.s, si, t, tau * .7, hold) * (D.form === "answer" ? .5 : .8);
  let v = D.soft || chill ? Math.max(.2 + .4 * D.lead * (1 - .5 * D.drums) + .1 * D.loud, k * (.3 + .45 * D.drums), s * .6 * D.drums) : D.build ? .2 + .4 * D.build + .4 * Math.exp(-((D.phase * (D.build > .6 ? 2 : 1)) % 1) * 2.4) : (D.hot ? .16 : .22) + .16 * D.bass + .75 * Math.max(k, s);
  const e = $("energy").value / 50; v = clamp(v); v = e <= 1 ? v + (.6 - v) * (1 - e) * .6 : Math.pow(v, 1 + (e - 1) * .6);
  const end = D.m.dur * 1000 - D.t; if (end < 6000) v *= clamp(end / 6000);
  if (safeOn()) v = safeLevel(DW.safe ||= {}, v, now);
  const out = Math.max(1, Math.round(clamp(v) * 100 * $("maxB").value / 100 * masterK));
  if (keepClear(ls[0])) return;
  if (Math.abs(out - DW.lastV) >= 4 || out >= 95 && DW.lastV < 95) { DW.lastV = out; ls.forEach(l => l.sendBright(out)); }
  // a strong snare turns the moving lights around (not more than about once every two beats)
  if (D.si !== DW.lastS) { const fresh = D.si >= 0 && D.t - d.s.t[D.si] < 120; DW.lastS = D.si;
    if (fresh && D.hot && !chill && d.s.s[D.si] > .6 && now - DW.flipAt > D.per * 1.8 && M.mode && D.cue.pattern !== "cross") { const f = flipOf(M.mode); if (f !== M.mode) { DW.flipAt = now; M.mode = f; const id = melkId(f); ls.forEach(l => l.send(l.P.effect(id, M.speed || 60, l))); } } }
}
