"use strict";
/* The song reader. Runs inside background workers, so mapping never slows the lights or the page.
   Plain math only (no browser audio needed): opens the WAV itself, splits it into bands and builds the map. */
(function (G) {
const HOP = 512, clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;

// WAV bytes -> one mono channel. Returns null for anything that isn't plain WAV (the browser decodes those instead).
function readWav(ab) {
  const v = new DataView(ab), id = o => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (ab.byteLength < 44 || id(0) !== "RIFF" || id(8) !== "WAVE") return null;
  let fmt = 0, ch = 0, sr = 0, bits = 0, at = 0, size = 0;
  for (let o = 12; o + 8 <= ab.byteLength;) {
    const k = id(o), n = v.getUint32(o + 4, true);
    if (k === "fmt ") { fmt = v.getUint16(o + 8, true); ch = v.getUint16(o + 10, true); sr = v.getUint32(o + 12, true); bits = v.getUint16(o + 22, true); if (fmt === 0xFFFE && n >= 26) fmt = v.getUint16(o + 32, true); }
    if (k === "data") { at = o + 8; size = Math.min(n, ab.byteLength - at); break; }
    o += 8 + n + (n & 1);
  }
  const by = bits / 8; if (!at || !ch || !sr || !((fmt === 1 && (bits === 16 || bits === 24 || bits === 32)) || (fmt === 3 && bits === 32))) return null;
  const len = Math.floor(size / (by * ch)), mono = new Float32Array(len), g = 1 / ch;
  if (bits === 24) { const u = new Uint8Array(ab, at); let p = 0; for (let i = 0; i < len; i++) { let s = 0; for (let c = 0; c < ch; c++, p += 3) s += (u[p] << 8 | u[p + 1] << 16 | u[p + 2] << 24) / 2147483648; mono[i] = s * g; } }
  else {
    const T = fmt === 3 ? Float32Array : bits === 16 ? Int16Array : Int32Array, k = fmt === 3 ? g : g / (bits === 16 ? 32768 : 2147483648);
    const d = at % by ? new T(ab.slice(at, at + len * by * ch)) : new T(ab, at, len * ch); let p = 0;
    for (let i = 0; i < len; i++) { let s = 0; for (let c = 0; c < ch; c++) s += d[p++]; mono[i] = s * k; }
  }
  return { mono, sr };
}
// the same filters the browser uses (Web Audio BiquadFilter formulas), Q = 0.7
function biquad(type, freq, sr) {
  const w = 2 * Math.PI * freq / sr, cs = Math.cos(w), q = type === "bandpass" ? .7 : Math.pow(10, .7 / 20), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  const b = type === "lowpass" ? [(1 - cs) / 2, 1 - cs, (1 - cs) / 2] : type === "highpass" ? [(1 + cs) / 2, -(1 + cs), (1 + cs) / 2] : [al, 0, -al];
  return [b[0] / a0, b[1] / a0, b[2] / a0, -2 * cs / a0, (1 - al) / a0];
}
// loudness of one band every HOP samples; keeps the filtered sound only when asked (needed for fine beat timing)
function bandRms(x, N, type, freq, sr, keep) {
  const [b0, b1, b2, a1, a2] = biquad(type, freq, sr), out = new Float32Array(N); let z1 = 0, z2 = 0;
  for (let f = 0, i = 0; f < N; f++) { let s = 0; for (const e = i + HOP; i < e; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; s += y * y; if (keep) keep[i] = y; }
    out[f] = Math.sqrt(s / HOP); if (z1 < 1e-20 && z1 > -1e-20) z1 = 0; if (z2 < 1e-20 && z2 > -1e-20) z2 = 0; }
  return out;
}
// ── The director's notes: everything that happens BETWEEN the beats ──
function fft(re, im) { // in place, power of two
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let L = 2; L <= n; L <<= 1) { const a = -2 * Math.PI / L, h = L >> 1; for (let k = 0; k < h; k++) { const c = Math.cos(a * k), d = Math.sin(a * k); for (let i = k; i < n; i += L) { const j = i + h, x = re[j] * c - im[j] * d, y = re[j] * d + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } } }
}
const pct = (arr, p) => { const a = Float32Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.floor(a.length * p))] || 1e-6; };
// real drum hits and synth notes, wherever they fall
function findHits(o, fps, minGap, sens, floor) {
  const N = o.length, w = Math.round(fps * .5), out = [], top = pct(o.filter(v => v > .02), .97); let sum = 0;
  const pre = new Float64Array(N + 1); for (let f = 0; f < N; f++) pre[f + 1] = pre[f] + o[f];
  for (let f = 2; f < N - 2; f++) {
    const v = o[f]; if (v < o[f - 1] || v < o[f + 1] || v < o[f - 2] || v < o[f + 2]) continue;
    const a = Math.max(0, f - w), b = Math.min(N, f + w), mean = (pre[b] - pre[a]) / (b - a);
    if (v < mean * sens || v < top * floor) continue;
    const s = clamp(v / top), last = out[out.length - 1];
    if (last && (f - last[0]) / fps < minGap) { if (s > last[1]) { last[0] = f; last[1] = s; } } else out.push([f, s]);
  }
  return out;
}
const LV = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_"; // 64 brightness steps, one letter each
function curve(e, fps, rate) { // loudness over time, 0..1 of this song's own range
  const n = Math.floor(e.length / fps * rate), hi = pct(e, .97); let s = "";
  for (let i = 0; i < n; i++) { const a = Math.floor(i * fps / rate), b = Math.max(a + 1, Math.floor((i + 1) * fps / rate)); let m = 0; for (let f = a; f < b && f < e.length; f++) m += e[f]; s += LV[Math.round(clamp(Math.pow(m / (b - a) / hi, .8)) * 63)]; }
  return s;
}
function directorNotes(mono, sr, fps, eF, eL, eM, eH, eZ, beats, bpm) {
  // a hit = the next moment is much louder than the last one (averaged over w steps, so the wobble of a deep bass wave is not a hit)
  const N = eF.length, rise = (e, w) => { const o = new Float32Array(N), hi = pct(e, .97), g = x => Math.log(1 + 12 * x / hi); for (let f = w; f < N - w; f++) { let a = 0, b = 0; for (let k = 0; k < w; k++) { a += e[f + k]; b += e[f - 1 - k]; } o[f] = Math.max(0, g(a / w) - g(b / w)); } return o; };
  const oL = rise(eL, 3), oM = rise(eM, 2), oH = rise(eH, 2), oZ = rise(eZ, 2), near = (o, f) => Math.max(o[f - 1] || 0, o[f], o[f + 1] || 0);
  const clap = new Float32Array(N); for (let f = 0; f < N; f++) clap[f] = Math.sqrt(oM[f] * near(oH, f)); // a snare or clap is loud in the middle AND the top at once
  
  // a real kick is also LOUD down low; a soft bass note is not
  const weigh = (list, e, min) => { const hi = pct(e, .97); return list.map(([f, s]) => [f, s * clamp(Math.max(e[f], e[f + 1] || 0, e[f + 2] || 0) / hi * 1.15)]).filter(x => x[1] >= min); };
  const close = (list, f, ms) => { let lo = 0, hi = list.length; while (lo < hi) { const m = lo + hi >> 1; if (list[m][0] < f) lo = m + 1; else hi = m; } return [list[lo - 1], list[lo]].some(x => x && Math.abs(x[0] - f) / fps * 1000 < ms); };
  const K = weigh(findHits(oL, fps, .1, 2, .4), eL, .4), Sn = weigh(findHits(clap, fps, .09, 2.2, .42), eM, .3);
  const H = findHits(oH, fps, .07, 1.7, .22).filter(([f]) => !close(Sn, f, 40)), Zp = findHits(oZ, fps, .09, 2, .3).filter(([f]) => !close(Sn, f, 45) && !close(K, f, 45));
  // hits that belong to a beat use the fine-tuned beat time
  let bi = 0; const time = list => { bi = 0; return list.map(([f]) => { const t = f / fps; while (bi < beats.length - 1 && beats[bi + 1] <= t) bi++; for (const j of [bi, bi + 1]) if (beats[j] != null && Math.abs(beats[j] - t) < .03) return Math.round(beats[j] * 1000); return Math.round(t * 1000); }); };
  const pack = list => ({ t: time(list), s: list.map(x => LV[Math.round(x[1] * 63)]).join("") });
  // sudden silences: the music was going, then it just stops
  const stops = [], loud = pct(eF, .9); let avg = 0;
  for (let f = 0, from = -1, was = 0; f < N; f++) {
    if (from < 0) { if (avg > loud * .3 && eF[f] < avg * .1) { from = f; was = avg; } avg += (eF[f] - avg) * (eF[f] > avg ? .08 : .015); }
    else if (eF[f] > was * .22) { const d = (f - from) / fps; if (d > .14 && d < 4) stops.push([Math.round(from / fps * 1000), Math.round(f / fps * 1000)]); from = -1; avg = eF[f]; }
    else if ((f - from) / fps >= 4) { from = -1; avg = eF[f]; }
  }
  // drum rolls: five or more fast, even hits in a row
  const beat = 60 / bpm, all = [...K, ...Sn].sort((a, b) => a[0] - b[0]).filter((x, i, a) => !i || (x[0] - a[i - 1][0]) / fps > .045), rolls = [];
  for (let i = 0; i < all.length;) { let j = i; while (j + 1 < all.length && (all[j + 1][0] - all[j][0]) / fps < Math.min(.2, beat * .36)) j++; if (j - i >= 4) rolls.push([Math.round(all[i][0] / fps * 1000), Math.round(all[j][0] / fps * 1000)]); i = j + 1; }
  // chords: which notes ring on each beat, so the same chord always gets the same color
  const D = 4, M = 4096, n4 = Math.floor(mono.length / D), lo = new Float32Array(n4); for (let i = 0; i < n4; i++) lo[i] = (mono[i * 4] + mono[i * 4 + 1] + mono[i * 4 + 2] + mono[i * 4 + 3]) / 4;
  const sr4 = sr / D, win = new Float32Array(M), pcOf = new Int8Array(M / 2).fill(-1); for (let i = 0; i < M; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / M);
  for (let i = 1; i < M / 2; i++) { const hz = i * sr4 / M; if (hz > 110 && hz < 1700) pcOf[i] = ((Math.round(12 * Math.log2(hz / 440)) + 9) % 12 + 12) % 12; } // 0 = C
  const re = new Float64Array(M), im = new Float64Array(M), chroma = beats.map(t => {
    const at = Math.round((t + beat / 2) * sr4) - M / 2, c = new Float64Array(12); for (let i = 0; i < M; i++) { re[i] = (lo[at + i] || 0) * win[i]; im[i] = 0; } fft(re, im);
    for (let i = 1; i < M / 2; i++) if (pcOf[i] >= 0) c[pcOf[i]] += Math.sqrt(Math.hypot(re[i], im[i])); const m = Math.min(...c); let x = 0; for (let i = 0; i < 12; i++) x += c[i] -= m; if (x > 0) for (let i = 0; i < 12; i++) c[i] /= x; return c; });
  const raw = chroma.map((_, i) => { const c = new Float64Array(12); for (let k = -1; k <= 1; k++) { const o = chroma[i + k]; if (o) for (let p = 0; p < 12; p++) c[p] += o[p] * (k ? .6 : 1); } let best = -1, b = 0; for (let q = 0; q < 24; q++) { const root = q % 12, v = c[root] * 1.15 + c[(root + (q > 11 ? 3 : 4)) % 12] + c[(root + 7) % 12]; if (v > best) { best = v; b = q; } } return b; });
  for (let i = 1; i < raw.length; i++) if (raw[i] !== raw[i - 1] && raw[i + 1] !== raw[i]) raw[i] = raw[i - 1]; // ignore one-beat blips
  return { kicks: pack(K), snares: pack(Sn), hats: pack(H), notes: pack(Zp), stops, rolls, chords: raw.map(v => LV[v]).join(""), loudC: curve(eF, fps, 20), bassC: curve(eL, fps, 20), leadC: curve(eM, fps, 20) };
}
function mapAudio(mono, sr, depth = 4) {
  if (sr !== 44100) { // everything is measured at 44.1 kHz, so the steps are the same size for every song
    const k = sr / 44100, n = Math.floor((mono.length - 1) / k), o = new Float32Array(Math.max(0, n));
    for (let i = 0; i < n; i++) { const x = i * k, j = x | 0; o[i] = mono[j] + (mono[j + 1] - mono[j]) * (x - j); }
    mono = o; sr = 44100;
  }
  const len = mono.length, N = Math.floor(len / HOP), fps = sr / HOP, low = depth >= 4 ? new Float32Array(len) : null;
  const eF = new Float32Array(N); for (let f = 0, i = 0; f < N; f++) { let s = 0; for (const e = i + HOP; i < e; i++) s += mono[i] * mono[i]; eF[f] = Math.sqrt(s / HOP); }
  const eL = bandRms(mono, N, "lowpass", 150, sr, low), eH = bandRms(mono, N, "highpass", 5000, sr), eM = bandRms(mono, N, "bandpass", 2000, sr), eZ = bandRms(mono, N, "bandpass", 3500, sr);

  // onset strength: rises in (log) energy, bass weighted
  const lg = x => Math.log(1 + 200 * x);
  const on = new Float32Array(N);
  for (let f = 1; f < N; f++) on[f] = Math.max(0, lg(eL[f]) - lg(eL[f - 1])) * 1.0 + Math.max(0, lg(eF[f]) - lg(eF[f - 1])) * .6 + Math.max(0, lg(eH[f]) - lg(eH[f - 1])) * .3;
  // remove slow trend, normalise
  const oz = new Float32Array(N); { const w = Math.round(fps); let s = 0; for (let f = 0; f < N; f++) { s += on[f]; if (f >= w) s -= on[f - w]; oz[f] = Math.max(0, on[f] - s / Math.min(f + 1, w)); } }
  let mx = 0; for (const v of oz) if (v > mx) mx = v; if (mx > 0) for (let f = 0; f < N; f++) oz[f] /= mx;

  // tempo: autocorrelation of the onset curve, weighted toward ~120 BPM
  const lagMin = Math.floor(fps * 60 / 185), lagMax = Math.ceil(fps * 60 / 68);
  let best = 0, bestLag = lagMin; const ac = [];
  for (let L = lagMin; L <= lagMax; L++) {
    let s = 0; for (let f = L; f < N; f++) s += oz[f] * oz[f - L];
    const bpm = 60 * fps / L, w = Math.exp(-.5 * Math.pow(Math.log2(bpm / 120) / .9, 2));
    ac[L] = s; if (s * w > best) { best = s * w; bestLag = L; }
  }
  // refine to a fraction of a frame
  const a0 = ac[bestLag - 1] || 0, a1 = ac[bestLag], a2 = ac[bestLag + 1] || 0, den = a0 - 2 * a1 + a2;
  const lag = bestLag + (den ? .5 * (a0 - a2) / den : 0), bpm = 60 * fps / lag;

  // beat tracking by dynamic programming: beats sit on strong onsets AND keep a steady spacing
  const P = lag, tight = 100, score = new Float32Array(N), back = new Int32Array(N).fill(-1);
  const pen = new Float64Array(Math.ceil(2 * P) + 3); for (let d = 1; d < pen.length; d++) { const r = Math.log(d / P); pen[d] = tight * r * r; } // spacing penalty, worked out once
  for (let t = 0; t < N; t++) {
    let bestS = 0, bestP = -1;
    for (let p = Math.max(0, Math.round(t - 2 * P)); p <= t - Math.round(P / 2); p++) {
      const s = score[p] - pen[t - p];
      if (s > bestS) { bestS = s; bestP = p; }
    }
    score[t] = oz[t] + bestS; back[t] = bestP;
  }
  let end = N - 1, bs = -1; for (let t = Math.max(0, N - Math.round(P)); t < N; t++) if (score[t] > bs) { bs = score[t]; end = t; }
  const beatF = []; for (let t = end; t >= 0; t = back[t]) beatF.unshift(t);
  const beats = beatF.map(f => f / fps);
  // strength of each beat (how hard it hits), 1 = average
  const bStr = beatF.map(f => { let m = 0; for (let k = Math.max(0, f - 2); k <= Math.min(N - 1, f + 2); k++) m = Math.max(m, on[k]); return m; });
  const avgStr = bStr.reduce((a, b) => a + b, 0) / Math.max(1, bStr.length);
  const strength = bStr.map(v => clamp(v / (avgStr || 1), .3, 3));

  // ── electric texture per beat ──
  // laser/zap: sharp rises in the 3.5 kHz band that are NOT drum hits (the bass band stays calm)
  // arp: how many of the four 16th-notes in the beat have their own synth note (rolling patterns)
  const dOn1 = e => { const o = new Float32Array(N); for (let f = 1; f < N; f++) o[f] = Math.max(0, lg(e[f]) - lg(e[f - 1])); return o; };
  const oZ = dOn1(eZ), oL1 = dOn1(eL), oM1 = dOn1(eM);
  const zSorted = [...oZ].filter(v => v > 0).sort((x, y) => x - y), zMed = zSorted[Math.floor(zSorted.length * .5)] || .01, z90 = zSorted[Math.floor(zSorted.length * .9)] || .05;
  // dense electronic songs light up "everything" on absolute scales, so both measures are ranked WITHIN the song:
  // 1.0 = the most electric beat of this song, 0.5 = typical for this song
  const laserRaw = [], slotPeaks = [];
  for (let i = 0; i < beatF.length; i++) {
    const f0 = beatF[i], f1 = beatF[i + 1] ?? Math.min(N, f0 + Math.round(lag));
    let zPeak = 0, lPeak = 0, zSum = 0;
    for (let f = f0; f < f1; f++) { if (oZ[f] > zPeak) zPeak = oZ[f]; if (oL1[f] > lPeak) lPeak = oL1[f]; zSum += oZ[f]; }
    const q = (f1 - f0) / 4, sl = []; for (let k = 0; k < 4; k++) { let m = 0; for (let f = Math.round(f0 + k * q); f < Math.round(f0 + (k + 1) * q); f++) m = Math.max(m, oM1[f] + oZ[f]); sl.push(m); }
    slotPeaks.push(sl);
    const drumness = clamp(lPeak / (zPeak + 1e-6) * .5); // a big bass hit at the same moment = probably a drum, not a laser
    laserRaw.push((zPeak + zSum * .15) * (1 - .6 * drumness));
  }
  const rank = arr => { const idx = arr.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), out = new Array(arr.length); idx.forEach(([, i], r) => out[i] = +(r / Math.max(1, arr.length - 1)).toFixed(2)); return out; };
  const allSlots = slotPeaks.flat().sort((x, y) => x - y), slotHi = allSlots[Math.floor(allSlots.length * .8)] || .05;
  const laser = rank(laserRaw), arp = rank(slotPeaks.map(sl => sl.filter(v => v > slotHi).length + sl.reduce((x, v) => x + v, 0) / (slotHi * 8)));
  // downbeat: which beat of four carries the most bass
  // "the 1": in this music the kick lands on beat 1 and the snare/clap on beats 2 and 4.
  // Score each of the 4 possible bar starts by kick-on-1 + snare-on-2&4 (minus snare on 1 & 3), plus a little bass.
  const pk = (o, f) => { let m = 0; for (let k = Math.max(0, f - 2); k <= Math.min(N - 1, f + 2); k++) m = Math.max(m, o[k]); return m; };
  const kAt = beatF.map(f => pk(oL1, f)), sAt = beatF.map(f => pk(oM1, f)), bAt = beatF.map(f => eL[f]);
  const kM = Math.max(1e-6, ...kAt), sM = Math.max(1e-6, ...sAt), bM = Math.max(1e-6, ...bAt);
  const phaseSum = [0, 0, 0, 0];
  for (let ph = 0; ph < 4; ph++) for (let i = ph; i + 3 < beatF.length; i += 4)
    phaseSum[ph] += kAt[i] / kM * 1.0 + (sAt[i + 1] + sAt[i + 3]) / sM * .6 - (sAt[i] + sAt[i + 2]) / sM * .3 + bAt[i] / bM * .3;
  const down = phaseSum.indexOf(Math.max(...phaseSum));

  // per-bar features
  const bars = [];
  for (let i = down; i + 4 <= beatF.length; i += 4) {
    const f0 = beatF[i], f1 = beatF[i + 4] ?? N; let e = 0, el = 0, eh = 0, o = 0, n = 0;
    for (let f = f0; f < f1; f++) { e += eF[f]; el += eL[f]; eh += eH[f]; o += on[f]; n++; }
    let lz = 0, ar = 0; for (let k = i; k < i + 4; k++) { lz += laser[k]; ar += arp[k]; }
    const hA = eH[f0] + eH[f0 + 1], hB = eH[Math.max(f0, f1 - 2)] + eH[Math.max(f0, f1 - 1)];
    bars.push({ t: beats[i], beat: i, e: e / n, low: el / n, high: eh / n, on: o / n, laser: lz / 4, arp: ar / 4, rise: (hB - hA) / (hA + hB + 1e-6) });
  }
  if (bars.length < 4) return { bpm, beats, strength, down, sections: [{ start: 0, end: len / sr, label: "Groove", e: .6 }], drops: [], feel: "Groovy", dur: len / sr };
  // energy relative to this song (10th..95th percentile -> 0..1)
  const es = bars.map(b => 20 * Math.log10(b.e + 1e-6)), sorted = [...es].sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * .1)], hi = sorted[Math.floor(sorted.length * .95)];
  bars.forEach((b, i) => b.en = clamp((es[i] - lo) / Math.max(1, hi - lo)));

  // where does the song change? novelty between the 4 bars before and after each bar
  const feat = b => [b.en, b.low / (b.e + 1e-6), b.high / (b.e + 1e-6) * 4, b.on * 3];
  const nov = bars.map((_, i) => {
    if (i < 2 || i > bars.length - 2) return 0;
    const A = bars.slice(Math.max(0, i - 4), i).map(feat), Bv = bars.slice(i, i + 4).map(feat);
    const avg = arr => arr[0].map((_, k) => arr.reduce((s, x) => s + x[k], 0) / arr.length);
    const a = avg(A), b = avg(Bv); return Math.hypot(...a.map((v, k) => v - b[k]));
  });
  const nm = [...nov].sort((a, b) => a - b), thr = Math.max(.12, nm[Math.floor(nm.length * .8)]);
  let cuts = [0];
  for (let i = 2; i < bars.length - 1; i++) {
    if (nov[i] >= thr && nov[i] >= nov[i - 1] && nov[i] >= (nov[i + 1] || 0) && i - cuts[cuts.length - 1] >= 4) {
      // snap to a 4-bar phrase if one is within a bar
      const snap = Math.round(i / 4) * 4; cuts.push(Math.abs(snap - i) <= 1 && snap - cuts[cuts.length - 1] >= 4 ? snap : i);
    }
  }
  cuts.push(bars.length);
  const sections = [];
  for (let k = 0; k < cuts.length - 1; k++) {
    const seg = bars.slice(cuts[k], cuts[k + 1]), e = seg.reduce((s, b) => s + b.en, 0) / seg.length;
    const slope = seg.length > 1 ? (seg[seg.length - 1].en - seg[0].en) : 0;
    const avg = key => seg.reduce((x, b) => x + b[key], 0) / seg.length;
    sections.push({ start: k === 0 ? 0 : seg[0].t, end: k === cuts.length - 2 ? len / sr : bars[cuts[k + 1]].t, e, slope, bar0: cuts[k], bars: seg.length, laser: +avg("laser").toFixed(2), arp: +avg("arp").toFixed(2), rise: +avg("rise").toFixed(2) });
  }
  // labels
  sections.forEach((s, k) => {
    const prev = sections[k - 1], next = sections[k + 1];
    if (s.e < .35) s.label = k === 0 ? "Intro" : !next ? "Outro" : "Breakdown";
    else if (s.e > .68 && prev && prev.e < s.e - .2) s.label = "Drop!";
    else if (s.e > .68) s.label = "Peak";
    else if (next && next.e > s.e + .15 && (s.slope > .05 || next.e > .68)) s.label = "Build-up";
    else s.label = "Groove";
  });
  const drops = sections.filter(s => s.label === "Drop!").map(s => s.start);
  const deep = {};
  // ── level 2: drum pattern on every beat + fills before each new part ──
  if (depth >= 2) {
    const dOn = e => { const o = new Float32Array(N); for (let f = 1; f < N; f++) o[f] = Math.max(0, lg(e[f]) - lg(e[f - 1])); return o; };
    const oL = dOn(eL), oM = dOn(eM), oH = dOn(eH), half = Math.round(P / 2);
    const peak = (o, f) => { let m = 0; for (let k = Math.max(0, f - 2); k <= Math.min(N - 1, f + 2); k++) m = Math.max(m, o[k]); return m; };
    const norm = arr => { const s = [...arr].sort((x, y) => x - y), p = s[Math.floor(s.length * .95)] || 1; return arr.map(v => +clamp(v / p).toFixed(2)); };
    deep.kick = norm(beatF.map(f => peak(oL, f)));
    deep.snare = norm(beatF.map(f => peak(oM, f)));
    deep.hat = norm(beatF.map(f => peak(oH, f + half)));
    const meanOn = bars.reduce((s, b) => s + b.on, 0) / bars.length;
    deep.fills = [];
    sections.forEach((s, k) => { if (!k) return; const b = bars[s.bar0 - 1]; if (b && b.on > meanOn * 1.3) for (let i = 0; i < 4; i++) deep.fills.push(b.beat + i); });
  }
  // ── level 3: which parts repeat (same theme each time it comes back) + the song's biggest moments ──
  if (depth >= 3) {
    const sf = s => { const seg = bars.slice(s.bar0, s.bar0 + Math.max(1, Math.round((s.end - s.start) / (240 / bpm)))); const n = seg.length || 1;
      const av = k => seg.reduce((x, b) => x + b[k], 0) / n, E = av("e") || 1e-6; return [s.e, av("low") / E, av("high") / E * 4, av("on") * 3]; };
    const feats = sections.map(sf); let next = 0;
    sections.forEach((s, k) => { for (let j = 0; j < k; j++) if (Math.hypot(...feats[k].map((v, i) => v - feats[j][i])) < .12) { s.theme = sections[j].theme; return; } s.theme = next++; });
    deep.themes = next;
    const sorted2 = [...strength].sort((x, y) => y - x), cut = sorted2[Math.floor(sorted2.length * .04)] || 9;
    deep.highlights = strength.map((v, i) => v >= Math.max(cut, 1.8) ? i : -1).filter(i => i >= 0);
  }

  // feel of the whole song
  const sum = k => bars.reduce((s, b) => s + b[k], 0), E = sum("e");
  const bass = sum("low") / E, bright = sum("high") / E * 4, density = beatF.length ? sum("on") / bars.length * 10 : 0;
  const feel = bpm >= 118 && density > .9 ? "Hype" : bpm < 98 || density < .45 ? "Chill" : bass > .62 && bright < .22 ? "Dark" : bright > .32 ? "Bright" : "Groovy";
  if (depth >= 4) {
    const H2 = 128, win = Math.round(.025 * sr / H2); // search ±25 ms around each beat
    const shifts = beats.map(bt => {
      const c = Math.round(bt * sr / H2); let best = 0, bv = -Infinity;
      for (let k = -win; k <= win; k++) {
        const s0 = (c + k) * H2; if (s0 < H2 || s0 + H2 > len) continue;
        let e1 = 0, e0 = 0; for (let i = 0; i < H2; i++) { const v = low[s0 + i], u = low[s0 - H2 + i]; e1 += v * v; e0 += u * u; }
        const d = Math.log(1e-9 + e1) - Math.log(1e-9 + e0); if (d > bv) { bv = d; best = k; }
      }
      return best * H2 / sr;
    });
    // median of neighbouring beats, so one wobbly beat can't jump around
    const smoothed = shifts.map((_, i) => { const w = shifts.slice(Math.max(0, i - 3), i + 4).sort((x, y) => x - y); return w[w.length >> 1]; });
    for (let i = 0; i < beats.length; i++) beats[i] += smoothed[i];
    deep.refinedMs = Math.round(smoothed.reduce((x, v) => x + Math.abs(v), 0) / smoothed.length * 1000);
  }
  Object.assign(deep, directorNotes(mono, sr, fps, eF, eL, eM, eH, eZ, beats, bpm));
  const barTex = bars.map(b => ({ laser: +b.laser.toFixed(2), arp: +b.arp.toFixed(2), en: +b.en.toFixed(2), rise: +b.rise.toFixed(2) }));
  return { laser, arp, barTex, bpm, beats, strength, down, sections, drops, feel, dur: len / sr, bars: bars.length, depth, ...deep, stats: { bass: +bass.toFixed(2), bright: +bright.toFixed(2), density: +density.toFixed(2) } };
}

G.SONGCORE = { readWav, mapAudio };
if (typeof WorkerGlobalScope !== "undefined" && G instanceof WorkerGlobalScope) G.onmessage = e => {
  const { id, ab, mono, sr, depth } = e.data;
  try { const w = ab ? readWav(ab) : { mono, sr }; if (!w) return G.postMessage({ id, unsupported: true, ab }, [ab]); G.postMessage({ id, map: mapAudio(w.mono, w.sr, depth) }); }
  catch (x) { G.postMessage({ id, error: x.message }); }
};
})(globalThis);
