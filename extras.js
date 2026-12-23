"use strict";
/* Loaded after app.js. Live pads · extra music styles · stage view · palettes · saved looks · sync tuner ·
   Wi-Fi and taught lights · epic scenes · keep-awake */

const LASER = [190, 240, 255], WHITE = [255, 255, 255], BLACK = [0, 0, 0];
const beatPhase = now => S.period ? clamp((now - S.lastBeat) / S.period, 0, 1.5) : 0;
const quiet = () => A.src === "music" && audio.paused || (S.toDrop > 0 && S.bpm && S.toDrop < 60 / S.bpm * .9);
const lit = (c, k) => quiet() ? BLACK : scale(c, clamp(k) * $("maxB").value / 100);

// ───────────────────────── live pads ─────────────────────────
// Held or tapped, they play over whatever is running, then hand straight back.
const PADS = [
  ["strobe", "Strobe", "Z", true], ["white", "White hit", "X", false], ["black", "Blackout", "C", true], ["freeze", "Freeze", "V", true],
  ["rainbow", "Rainbow", "B", true], ["color", "Color hit", "N", false], ["drop", "DROP!", "M", false],
];
const PAD = {
  held: new Set(), white: 0, color: 0, hue: 0, dropAt: 0, frozen: null, was: false,
  press(id) {
    if (id === "white") this.white = 1; else if (id === "color") { this.hue += 137; this.color = 1; } else if (id === "drop") this.dropAt = performance.now();
    else { this.held.add(id); if (id === "freeze") this.frozen = new Map(T().map((l, i) => [i, l.shown.slice()])); }
    const b = document.querySelector(`[data-pad=${id}]`); if (b) { b.classList.add("hit"); if (!this.held.has(id)) setTimeout(() => b.classList.remove("hit"), 180); }
  },
  release(id) { this.held.delete(id); const b = document.querySelector(`[data-pad=${id}]`); if (b) b.classList.remove("hit"); },
  // returns a function that recolors light i, or null when no pad is active
  frame(now, dt) {
    const h = this.held, dropAge = this.dropAt ? now - this.dropAt : 1e9, on = h.size || this.white > .03 || this.color > .03 || dropAge < 5000;
    if (!on) { if (this.was) { this.was = false; this.dropAt = 0; if (fxNative && curFxKey && !driver) playShared(curFxKey); else if (!driver) outAll(lastBase || state.manual); } return null; }
    this.was = true; const w = this.white, k = this.color; this.white *= .86; this.color *= .9;
    const slow = safeOn(), flash = Math.floor(now / (slow ? 170 : 62)) % 2 === 0;
    return (c, i) => {
      if (h.has("freeze") && this.frozen) c = this.frozen.get(i) || c;
      if (h.has("rainbow")) c = hsv(now * .5 + i * 70, 1, 1);
      if (dropAge < 5000) c = dropAge < 450 ? BLACK : dropAge < 1000 ? (slow || Math.floor(dropAge / 60) % 2 ? WHITE : BLACK) : scale(hsv(now * .7 + i * 90, 1, 1), .35 + .65 * Math.exp(-((dropAge - 1000) % 460) / 180));
      if (k > .03) c = mix(c, hsv(this.hue + i * 40, 1, 1), clamp(k * 1.4));
      if (w > .03) c = mix(c, WHITE, w);
      if (h.has("strobe")) c = flash ? WHITE : BLACK;
      if (h.has("black")) c = BLACK;
      return c;
    };
  },
};
PADS.forEach(([id, n, key, hold]) => {
  const b = document.createElement("button"); b.className = "pad"; b.dataset.pad = id; b.innerHTML = `${n}<kbd>${key}</kbd>`; b.title = hold ? "Hold" : "Tap";
  b.addEventListener("pointerdown", e => { e.preventDefault(); b.setPointerCapture(e.pointerId); PAD.press(id); });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach(ev => b.addEventListener(ev, () => PAD.release(id)));
  b.addEventListener("contextmenu", e => e.preventDefault()); $("pads").appendChild(b);
});
const typing = e => e.target.matches("input[type=text],input[type=search],input[type=number],input[type=time],select,textarea") || e.ctrlKey || e.metaKey || e.altKey;
const padKey = e => PADS.find(p => p[2].toLowerCase() === e.key.toLowerCase());
document.addEventListener("keydown", e => { if (typing(e)) return; const p = padKey(e); if (p && !e.repeat) PAD.press(p[0]); if (e.key.toLowerCase() === "f") $("stageFull").click(); });
document.addEventListener("keyup", e => { const p = padKey(e); if (p) PAD.release(p[0]); });
addEventListener("blur", () => PADS.forEach(p => PAD.release(p[0])));

// ───────────────────────── extra music styles ─────────────────────────
const X2 = { rip: [], idx: 0, a: 0, b: 0, ca: WHITE, cb: WHITE, hue: 0, flow: 0, zap: 0, env: 0, col: BLACK, glit: 0 };
const nextPal = pal => pal[++X2.idx % pal.length];
const EXT = {
  ripple: { n: "Ripple", d: "Each hit rolls from light to light",
    fn: ({ now, beat, pal, floor }) => { if (beat || S.snare.hit) { X2.rip.unshift({ t: now, c: nextPal(pal), k: beat ? 1 : .7 }); X2.rip.length = Math.min(X2.rip.length, 12); } X2.now = now; X2.floor = floor; return X2.at(0); },
    per: i => { const [c, k] = X2.at(i); return lit(c, k); } },
  duel: { n: "Duel", d: "Kick on one light, snare on the other",
    fn: ({ beat, pal }) => { if (beat) { X2.a = 1; X2.ca = nextPal(pal); } if (S.snare.hit) { X2.b = 1; X2.cb = nextPal(pal); } X2.a *= .83; X2.b *= .8; return X2.a >= X2.b ? [X2.ca, .04 + .96 * X2.a] : [X2.cb, .04 + .96 * X2.b]; },
    per: i => i % 2 ? lit(X2.cb, .04 + .96 * X2.b) : lit(X2.ca, .04 + .96 * X2.a) },
  harmony: { n: "Harmony", d: "Every note has its own color",
    fn: ({ beat, floor, smooth }) => { const h = noteHue(); if (h) { X2.nx = lerp(X2.nx || h[0], h[0], .22 - .15 * smooth); X2.ny = lerp(X2.ny || h[1], h[1], .22 - .15 * smooth); } if (beat) X2.env = 1; X2.env *= .87;
      X2.hue = Math.atan2(X2.ny || 0, X2.nx || 1) * 180 / Math.PI; return [hsv(X2.hue, 1, 1), floor + (1 - floor) * Math.max(X2.env, S.n.mid * .75)]; },
    per: (i, n) => scale(hsv(X2.hue + i * 360 / (n + 1), 1, 1), R.outK) },
  liquid: { n: "Liquid", d: "The louder it gets, the faster color pours",
    fn: ({ dt, pal, beat }) => { X2.flow += dt * (.1 + 2.2 * Math.pow(S.smoothLoud, 2)); if (beat) X2.flow += .12; return [mix(cyc(pal, X2.flow), WHITE, S.n.high * .15), .22 + .78 * S.smoothLoud]; },
    per: i => scale(cyc(curPal(), X2.flow + i * .6), R.outK) },
  lasers: { n: "Laser stabs", d: "Deep glow, icy cuts on the highs",
    fn: ({ now, beat, pal }) => { if (S.hat.hit) X2.zap = Math.max(X2.zap, clamp(.35 + .3 * (S.hat.str - 1))); if (S.snare.hit) X2.zap = 1; if (beat) { X2.env = 1; X2.col = nextPal(pal); } X2.zap *= .55; X2.env *= .84; return [mix(X2.col, LASER, X2.zap), Math.max(.07, X2.env * .55, X2.zap)]; } },
  gate: { n: "Trance gate", d: "Chopped 16ths locked to the tempo",
    fn: ({ now, beat, pal, dt }) => { if (beat) X2.bar = (X2.bar || 0) + 1; X2.flow += dt * .25; const step = Math.floor(beatPhase(now) * 4) % 4, pat = [[1, .1, .8, .6], [1, .6, .1, .8], [1, .1, .1, .9], [1, .8, .6, .8]][(X2.bar >> 2) % 4]; return [cyc(pal, X2.flow), S.period ? pat[step] * (.45 + .55 * S.smoothLoud) : S.n.loud]; } },
  comets: { n: "Comets", d: "Bright hits with long color-shifting tails",
    fn: ({ beat, pal, dt }) => { if (beat) { X2.env = 1; X2.col = nextPal(pal); } X2.env *= .945; X2.col = hueShift(X2.col, dt * 70); return [mix(X2.col, WHITE, clamp((X2.env - .85) * 4)), Math.pow(X2.env, 1.5)]; } },
  glitter: { n: "Glitter", d: "Soft color, sparkles with the hi-hats",
    fn: ({ dt, pal }) => { X2.flow += dt * .12; if (S.hat.hit || Math.random() < S.n.high * .1) X2.glit = 1; X2.glit *= .5; return [mix(cyc(pal, X2.flow), WHITE, X2.glit * .9), Math.max(.25 + .3 * S.smoothLoud, X2.glit)]; } },
  sub: { n: "Sub drop", d: "Bass pulls the color from blue to red",
    fn: ({ nb, smooth }) => { X2.env = lerp(X2.env, nb, .55 - .35 * smooth); return [hsv(230 - 235 * Math.pow(X2.env, 1.4), 1, 1), .06 + .94 * Math.pow(X2.env, 1.7)]; } },
};
X2.at = i => { const delay = i * 130; for (const r of X2.rip) { const age = X2.now - r.t - delay; if (age >= 0) return [r.c, Math.max(X2.floor || 0, r.k * Math.exp(-age / 260))]; } return [curPal()[0], X2.floor || 0]; };
// which of the 12 notes is strongest right now, as a point on the color circle
function noteHue() {
  const B = A.buf, hz = A.ctx.sampleRate / A.an.fftSize; let x = 0, y = 0, tot = 0;
  for (let i = Math.ceil(380 / hz); i < 2100 / hz; i++) { const v = B[i]; if (v < 110 || v < B[i - 1] || v < B[i + 1]) continue; const pc = 12 * Math.log2(i * hz / 440), a = pc / 12 * 2 * Math.PI, w = (v - 110) ** 2; x += Math.cos(a) * w; y += Math.sin(a) * w; tot += w; }
  return tot ? [x / tot, y / tot] : null;
}
STYLES.splice(2, 0, ...Object.entries(EXT).map(([id, s]) => ({ id, n: s.n, d: s.d })));
renderStyles();

// ───────────────────────── palettes ─────────────────────────
const px = s => s.split(" ").map(h => hex2rgb("#" + h));
const MORE_PALS = { sunset: ["Sunset", px("ff5a00 ff0a54 8a00c8 ffb000")], cyber: ["Cyberpunk", px("fcee09 ff003c 00f0ff 9d00ff")], toxic: ["Toxic", px("a6ff00 00ff55 e5ff00 00b38a")], blood: ["Blood moon", px("ff0000 8a0010 ff3b00 c4003d")], miami: ["Miami", px("ff2e93 00d9ff ff8a00 7a3cff")],
  aurora: ["Aurora", px("00ff9d 00b7ff 7b2cff 00ffd0")], gold: ["Black & gold", px("ffb000 ff7a00 ffd66b ff9500")], galaxy: ["Galaxy", px("2b00ff a100ff ff00b8 0072ff")], redblue: ["Red vs blue", px("ff0000 0022ff")], purplegreen: ["Purple vs green", px("9b00ff 00ff3c")], mono: ["White only", px("ffffff dfeaff")] };
for (const [k, [n, c]] of Object.entries(MORE_PALS)) PALETTES[k] = { n, c };
let myPal = load("myPal", ["#ff00c8", "#00e5ff", "#ffe600"]);
PALETTES.custom = { n: "✎ My palette", c: myPal.map(hex2rgb) };
$("palette").innerHTML = Object.entries(PALETTES).map(([k, p]) => `<option value="${k}">${esc(p.n)}</option>`).join("");
$("palette").value = PALETTES[load("palette", "auto")] ? load("palette", "auto") : "auto";
function renderMyPal() {
  const w = $("myPal"); w.innerHTML = "";
  myPal.forEach((c, i) => { const inp = document.createElement("input"); inp.type = "color"; inp.className = "cpick"; inp.value = c; inp.setAttribute("aria-label", "Palette color " + (i + 1)); inp.oninput = e => { myPal[i] = e.target.value; keepPal(); }; w.appendChild(inp); });
}
function keepPal() { save("myPal", myPal); PALETTES.custom.c = myPal.map(hex2rgb); $("palette").value = "custom"; save("palette", "custom"); }
$("palAdd").onclick = () => { if (myPal.length < 8) { myPal.push(rgb2hex(hsv(Math.random() * 360, 1, 1))); keepPal(); renderMyPal(); } };
$("palDel").onclick = () => { if (myPal.length > 1) { myPal.pop(); keepPal(); renderMyPal(); } };
$("palRnd").onclick = () => { const h = Math.random() * 360, g = pickOne([[0, 30, 60, 180], [0, 120, 240], [0, 180, 30, 210], [0, 60, 300, 330]]); myPal = g.map(x => rgb2hex(hsv(h + x, 1, 1))); keepPal(); renderMyPal(); };
renderMyPal();

// ───────────────────────── show controls ─────────────────────────
const slide = (id, d, f, go) => { const el = $(id); el.value = load(id, d); $(id + "Val").textContent = f(+el.value); el.oninput = () => { save(id, +el.value); $(id + "Val").textContent = f(+el.value); if (go) go(+el.value); }; };
slide("energy", 50, v => v < 20 ? "Calm" : v < 42 ? "Easy" : v < 59 ? "Normal" : v < 82 ? "Big" : "Extreme");
slide("nudge", 0, v => v === 0 ? "Spot on" : (v > 0 ? "Lights " + v + " ms earlier" : "Lights " + -v + " ms later"), () => updateLead());
slide("master", 100, v => v + "%", v => { masterK = v / 100; T().forEach(l => { if (fxNative && l.P.bright && fxNativeLights.includes(l)) sendBright(l, Math.max(1, Math.round(l.cfg.bright * masterK))); }); if (!driver && !fxNative) outAll(lastBase || state.manual); });
$("safe").checked = load("safe", false); $("safe").onchange = e => { save("safe", e.target.checked); toast(e.target.checked ? "Flashes limited to 3 a second" : "Flash limit off"); };

// saved looks: the whole music setup under one name
const LOOK_IDS = ["palette", "punch", "sens", "smooth", "floor", "maxB", "energy", "reactTo", "between", "drops", "strobe", "blackouts", "variety", "focus", "wallMotion"];
let looks = load("looks", []);
const grab = el => el.type === "checkbox" ? el.checked : el.value;
function renderLooks() {
  const w = $("looks"); w.innerHTML = "";
  looks.forEach((k, i) => { const b = document.createElement("button"); b.className = "chip"; b.innerHTML = `★ ${esc(k.name)}<span class="x" title="Delete">✕</span>`;
    b.onclick = () => { for (const [id, v] of Object.entries(k.v)) { const el = $(id); if (!el) continue; if (el.type === "checkbox") { el.checked = v; el.onchange && el.onchange({ target: el }); } else { el.value = v; const f = el.oninput || el.onchange; f && f({ target: el }); } }
      style = k.style; save("style2", style); renderStyles(); groupMode = k.groupMode; save("groupMode", groupMode); renderGroupMode(); if (k.pal) { myPal = k.pal.slice(); PALETTES.custom.c = myPal.map(hex2rgb); save("myPal", myPal); renderMyPal(); } toast("★ " + k.name); };
    b.querySelector(".x").onclick = e => { e.stopPropagation(); looks.splice(i, 1); save("looks", looks); renderLooks(); }; w.appendChild(b); });
  $("lookHint").hidden = looks.length > 0;
}
$("lookSave").onclick = () => { const name = $("lookName").value.trim() || STYLES.find(s => s.id === style).n.replace(/[^\w\s/&]/g, "").trim() + " " + (looks.length + 1);
  looks.push({ name, style, groupMode, pal: $("palette").value === "custom" ? myPal.slice() : null, v: Object.fromEntries(LOOK_IDS.map(id => [id, grab($(id))])) }); save("looks", looks); $("lookName").value = ""; renderLooks(); toast("Saved “" + name + "”"); };
renderLooks();

// ───────────────────────── sync tuner ─────────────────────────
// Click and flash once a second, using exactly the timing the show uses. Slide until they land together.
const TUNER = { on: false, t0: 0, next: 0 };
$("tuneBtn").onclick = () => {
  if (TUNER.on) { stopDriver(); return; }
  if (driver && driver.id === "sync") stopSync(true); audio.pause(); ensureCtx();
  const ctx = A.ctx; TUNER.on = true; TUNER.t0 = ctx.currentTime + .4; TUNER.next = 0; $("tuneBtn").textContent = "■ Stop tuning";
  const g = ctx.createGain(); g.gain.value = .5; g.connect(ctx.destination); TUNER.g = g;
  setDriver("tune", () => {
    while (TUNER.t0 + TUNER.next < ctx.currentTime + .4) { const o = ctx.createOscillator(), e = ctx.createGain(), at = TUNER.t0 + TUNER.next++; o.frequency.value = 1400; e.gain.setValueAtTime(1, at); e.gain.exponentialRampToValueAtTime(.001, at + .06); o.connect(e).connect(g); o.start(at); o.stop(at + .07); }
    const ms = (ctx.currentTime - TUNER.t0) * 1000 - LEAD.out + LEAD.lag + nudge(), ph = ((ms % 1000) + 1000) % 1000; return ms > -60 && ph < 130 ? WHITE : [4, 0, 12];
  }, { same: true });
};
const stop0 = stopDriver;
stopDriver = function (r) { const id = driver && driver.id; stop0(r); if (id === "tune") { TUNER.on = false; $("tuneBtn").textContent = "🎯 Tune by eye and ear"; try { TUNER.g.disconnect(); } catch { } if (!r) outAll(state.manual); } };
setInterval(() => { if (!$("page-sync").classList.contains("on")) return; const ls = T(); $("leadInfo").textContent = ls.length ? `Lights take about ${Math.round(LEAD.lag)} ms · sound takes about ${Math.round(LEAD.out)} ms · beats sent ${Math.abs(Math.round(LEAD.ms))} ms ${LEAD.ms >= 0 ? "ahead" : "behind"}` : "Connect a light to measure its timing"; }, 1000);

// ───────────────────────── stage view ─────────────────────────
const STAGE = { on: load("stage", true), parts: [], ring: 0, spin: 0, last: 0,
  // what the moving mode running on a Magic Lantern light looks like at position x (0..1)
  sim(name, x, t, speed) {
    const n = name.toLowerCase(), cols = fxColors(n.replace(/ \(reverse\)| back$/, "")), N = cols.length, dir = /back|reverse/.test(n) ? -1 : 1, p = t * (.15 + speed / 100 * .9) * dir, fr = v => v - Math.floor(v), at = v => cols[((Math.floor(v) % N) + N) % N];
    const dot = n.match(/^(.*?) (?:dot|colors) in (\w+)/); if (dot) { const u = fr(x * 2 - p), c = /7/.test(dot[1]) ? RAINBOW7[((Math.floor(x * 2 - p) % 7) + 7) % 7] : NAMED[dot[1]] || WHITE; return u > .78 ? c : scale(NAMED[dot[2]] || WHITE, .3); }
    if (/curtain|flush/.test(n)) { const o = /open/.test(n), u = fr(Math.abs(p) * 1.4), d = Math.abs(x - .5) * 2, k = o ? d < u : d > 1 - u; return k ? at(Math.abs(p) * 1.4) : scale(at(Math.abs(p) * 1.4 + N - 1), .15); }
    if (/tail/.test(n)) { const v = x * 2 - p, u = fr(v); return scale(at(v), Math.pow(dir > 0 ? u : 1 - u, 2.2)); }
    if (/race|marquee|running/.test(n)) { const v = x * N * .9 - p * 3, u = fr(v); return scale(at(v), u < .62 ? 1 : .08); }
    if (/jump/.test(n)) return at(t * 2); if (/strobe/.test(n)) return Math.floor(t * 8) % 2 ? at(t * 4) : BLACK;
    const v = x * 2.5 - p * 1.5; return scale(cyc(cols, ((v % N) + N) % N), .55 + .45 * Math.sin((x * 9 - p * 6)));
  },
  list() {
    const c = T(); if (c.length) return c.map(l => ({ name: l.cfg.name, c: l.on ? l.shown : BLACK, bar: l.P.fx === FX_MELK || !!l.P.pixels, l }));
    return [{ name: "Wall light", c: liveColor, bar: true, demo: true }, { name: "Strips", c: liveColor, bar: false }];
  },
  draw(g, w, h) {
    const now = performance.now(), t = now / 1000, ls = this.list(), floor = h * .74, strips = ls.filter(x => !x.bar), bars = ls.filter(x => x.bar), run = A.ctx && A.active;
    const css = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`, glow = c => Math.max(...c) / 255;
    g.fillStyle = "#07070d"; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    // strips wash the room from the ceiling line
    strips.forEach((s, i) => { const x0 = w * i / strips.length, x1 = w * (i + 1) / strips.length, cx = (x0 + x1) / 2, a = glow(s.c), r = g.createRadialGradient(cx, 0, 10, cx, 0, w * .62 / Math.sqrt(strips.length)); r.addColorStop(0, css(s.c, .75)); r.addColorStop(.5, css(s.c, .2)); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, w, floor); g.fillStyle = css(mix(s.c, WHITE, .35 * a), a > .02 ? 1 : .1); g.fillRect(x0 + 8, 6, x1 - x0 - 16, 7); });
    // wall lights, LED by LED
    const mode = driver && driver.id === "sync" && M.mode && driver.skip ? M.mode : fxNative && curFxKey ? (SHARED_FX.find(e => e.key === curFxKey) || {}).name : null;
    bars.forEach((b, i) => { const n = 44, bw = Math.min(w * .7, w / bars.length * .8), x0 = w * (i + .5) / bars.length - bw / 2, y = h * .36, k = WB.lastV && mode === M.mode ? WB.lastV / 100 : 1; let avg = [0, 0, 0];
      for (let j = 0; j < n; j++) { let c = b.c; if (b.l && b.l.P.pixels && b.l.hist && driver) { const o = Math.abs(j / n - .5) * 2 * 700, e = b.l.hist.find(q => now - q[0] >= o); c = e ? e[1] : c; } else if (mode && (!b.l || b.l.P.fx === FX_MELK)) c = scale(this.sim(mode, j / n, t, M.speed || +$("speed").value), k);
        avg = avg.map((v, q) => v + c[q] / n); const px0 = x0 + j * bw / n, a = glow(c); if (a > .05) { const mx = px0 + bw / n / 2, q = g.createRadialGradient(mx, y + 6, 2, mx, y + 6, 78); q.addColorStop(0, css(c, .34)); q.addColorStop(.4, css(c, .1)); q.addColorStop(1, css(c, 0)); g.fillStyle = q; g.fillRect(mx - 78, y - 72, 156, 156); } g.fillStyle = css(mix(c, WHITE, .3 * a), 1); g.fillRect(px0 + 2, y, bw / n - 4, 12); }
      const r = g.createRadialGradient(x0 + bw / 2, y, 10, x0 + bw / 2, y, bw * .75); r.addColorStop(0, css(avg, .5)); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, w, h); b.avg = avg; });
    // spectrum skyline standing on the floor
    const main = bars[0] ? bars[0].avg : liveColor, second = strips[0] ? strips[0].c : liveColor;
    if (run) { const hz = A.ctx.sampleRate / A.an.fftSize, nB = 64, bw = w / nB;
      for (let i = 0; i < nB; i++) { const m = Math.abs(i - nB / 2 + .5) / (nB / 2), f0 = 35 * Math.pow(400, m), k0 = Math.floor(f0 / hz), k1 = Math.ceil(f0 * 1.12 / hz); let s = 0; for (let k = k0; k <= k1; k++) s = Math.max(s, A.buf[k] || 0); const v = Math.pow(s / 255, 2) * h * .42, c = mix(main, second, m); g.fillStyle = css(mix(c, WHITE, .1), .5); g.fillRect(i * bw + 3, floor - v, bw - 6, v); g.fillStyle = css(c, .13); g.fillRect(i * bw + 3, floor, bw - 6, v * .5); } }
    // floor shine
    const fg = g.createLinearGradient(0, floor, 0, h); fg.addColorStop(0, css(mix(main, second, .5), .32)); fg.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = fg; g.fillRect(0, floor, w, h - floor);
    // kicks throw sparks, beats send a ring
    if (run && S.lastBeat !== this.last) { this.last = S.lastBeat; this.ring = 1; for (let k = 0; k < 10 + 14 * clamp(S.strength - .6); k++) this.parts.push({ x: w / 2 + (Math.random() - .5) * w * .6, y: floor, vx: (Math.random() - .5) * 9, vy: -4 - Math.random() * 13, a: 1, c: Math.random() < .5 ? main : second }); if (this.parts.length > 260) this.parts.splice(0, this.parts.length - 260); }
    this.parts = this.parts.filter(p => p.a > .03); for (const p of this.parts) { p.x += p.vx; p.y += p.vy; p.vy += .38; p.a *= .95; if (p.y > floor) { p.y = floor; p.vy *= -.4; } g.fillStyle = css(mix(p.c, WHITE, .4), p.a); g.fillRect(p.x, p.y, 5, 5); }
    if (this.ring > .03) { g.strokeStyle = css(mix(main, WHITE, .2), this.ring * .6); g.lineWidth = 5; g.beginPath(); g.ellipse(w / 2, floor + (h - floor) * .35, 60 + (1 - this.ring) * w * .5, 8 + (1 - this.ring) * h * .13, 0, 0, 7); g.stroke(); this.ring *= .92; }
    g.globalCompositeOperation = "source-over";
    g.font = "600 20px system-ui"; g.fillStyle = "rgba(255,255,255,.55)"; g.textAlign = "left";
    g.fillText(!T().length ? "Preview: connect lights to see them here" : mode ? "Wall light: " + mode : driver && driver.id !== "sync" ? (allScenes().find(s => s.id === driver.id) || { n: "" }).n : STYLES.find(s => s.id === style).n, 22, h - 20);
  } };
document.querySelectorAll("[data-view]").forEach(b => { b.classList.toggle("on", (b.dataset.view === "stage") === STAGE.on); b.onclick = () => { STAGE.on = b.dataset.view === "stage"; save("stage", STAGE.on); document.querySelectorAll("[data-view]").forEach(x => x.classList.toggle("on", x === b)); }; });
$("stageFull").onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else { showTab("sync"); $("stageWrap").requestFullscreen().catch(() => toast("Full screen isn't available here")); } };

// ───────────────────────── Wi-Fi and taught lights ─────────────────────────
async function addWled(ip, quietly) {
  let l = lights.find(x => x.id === "wled:" + ip); if (!l) { l = new Light(new WledDevice(ip)); lights.push(l); }
  try { await l.open(); if (l.cfg.name === "WLED " + ip) l.cfg.name = l.device.name; l.persist(); const s = load("wled", []); if (!s.includes(ip)) save("wled", [...s, ip]); renderAll(); if (!quietly) toast(`Connected ${l.cfg.name}: ${l.device.leds} separate LEDs`); }
  catch (e) { l.status = "Can't reach it"; renderAll(); if (!quietly) toast("Can't reach " + ip + ". Same Wi-Fi? If your browser asked about local network access, allow it."); }
}
$("wledAdd").onclick = () => { const ip = $("wledIp").value.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, ""); if (!validHost(ip)) return toast("Type its address, like 192.168.1.50 or wled-lamp.local"); addWled(ip); };
load("wled", []).forEach(ip => addWled(ip, true));
const FORGET = new MutationObserver(() => { const keep = load("wled", []).filter(ip => lightCfgs["wled:" + ip]); if (keep.length !== load("wled", []).length) save("wled", keep); }); FORGET.observe($("lightCards"), { childList: true });

const TF = ["name", "match", "svc", "init", "on", "off", "rgb", "bright", "bmax", "check"];
const teachRead = () => Object.fromEntries(TF.map(k => [k, $("t_" + k + "_").value.trim()]));
$("teachSave").onclick = () => { const d = teachRead(), bad = checkTaught(d); $("teachMsg").textContent = bad || ""; if (bad) return;
  const id = "taught_" + d.name.toLowerCase().replace(/\W+/g, "_"); taught[id] = d; save("taught", taught); PROTOCOLS[id] = taughtProto(d); if (d.svc) SERVICES.push(d.svc.length === 4 ? parseInt(d.svc, 16) : d.svc.toLowerCase());
  $("teachMsg").textContent = `Saved. Add the light, then choose “${d.name} (taught)” as its model.`; renderAll(); };
$("teachTry").onclick = async () => { const d = teachRead(), bad = checkTaught(d); $("teachMsg").textContent = bad || ""; if (bad) return; const l = target !== "all" ? lights.find(x => x.id === target) : T()[0]; if (!l || !l.connected) { $("teachMsg").textContent = "Connect the light first, and pick it at the top."; return; }
  const p = taughtProto(d); stopDriver(); if (p.init) await l.seq(p.init()); const on = p.on(); if (on) await l.seq(on); await sleep(150); await l.seq(p.rgb(255, 0, 0)); $("teachMsg").textContent = `Sent “on” and red to ${l.cfg.name}. Did it turn red?`; };
$("famList").textContent = Object.values(PROTOCOLS).map(p => p.name).join(" · ");

// ───────────────────────── epic scenes ─────────────────────────
const pc = s => px(s);
const EPIC = [
  ["plasma", "Plasma Core", "Pulsing violet and white-hot blue", swell(pc("7a00ff 00a2ff ff00d4 2b00ff"), 1.2, .6, .9)], ["warp", "Warp Drive", "Streaks of cyan and violet", stream(pc("00e5ff 6a00ff ffffff 0040ff"), .32, .7)],
  ["supernova", "Supernova", "Builds, bursts white, cools to ember", (t, dt, X) => { const x = (t * X.sp() / 6) % 1; return x < .6 ? scale(mix(H("#2a00a0"), H("#ff3c00"), x / .6), .15 + x) : x < .68 ? WHITE : mix(H("#ffb000"), H("#5a0030"), ease((x - .68) / .32)); }],
  ["blackhole", "Black Hole", "Color swirls in and vanishes", (t, dt, X) => { const x = (t * X.sp() / 3.5) % 1, i = Math.floor(t * X.sp() / 3.5); return scale(hsv(260 + i * 47 + x * 120, 1, 1), Math.pow(1 - x, 2)); }],
  ["neonrain", "Neon Rain", "Drops of pink and cyan in the dark", (t, dt, X) => { const s = Math.floor(t * 7 * X.sp()), f = t * 7 * X.sp() - s, on = hash(s) < .45; return on ? scale(hash(s + 3) < .5 ? H("#ff1fb4") : H("#00e5ff"), 1 - f * .85) : [6, 0, 18]; }],
  ["tesla", "Tesla Coil", "Crackling electric arcs", (t, dt, X) => { const s = Math.floor(t * 18 * X.sp()), r = hash(s); return r > .86 ? LASER : r > .7 ? H("#6a3dff") : scale(H("#2400a8"), .25 + .2 * noise(t * 5, 3)); }],
  ["reactor", "Reactor", "Green core breathing hard", swell(pc("00ff4c 9dff00 00ffa2"), 1.8, .75, 1.3)], ["dragon", "Dragon Fire", "Roaring orange with blue heat", (t, dt, X) => { const n = noise(t * 5 * X.sp(), 7); return n > .82 ? H("#3a6bff") : scale(mix([255, 20, 0], [255, 170, 0], n), .4 + .6 * noise(t * 12 * X.sp(), 9)); }],
  ["glitch", "Glitch", "Digital stutters and color tears", (t, dt, X) => { const s = Math.floor(t * 9 * X.sp()), r = hash(s); return r < .12 ? BLACK : r < .24 ? WHITE : r < .5 ? H("#00f0ff") : cyc(pc("ff003c 7a00ff"), t * X.sp() / 2); }],
  ["chrome", "Liquid Chrome", "Cool silver sliding to violet", shimmer(pc("c8d8ff 8a9cff e6f0ff b48cff"), 2.4, .3)], ["vault", "Gold Vault", "Rich molten gold", shimmer(pc("ffa800 ff6a00 ffd35c ff8c00"), 2.2, .35)], ["abyss", "The Abyss", "Black-blue with rare glimmers", sparkle([0, 4, 38], [0, 210, 255], .8)],
  ["hyper", "Hyperpop", "Sugar-rush color slams", jump(pc("ff2bd6 00ffc8 fff000 7a2bff ff5a00"), 3.4)], ["ghost", "Ghost Ship", "Sickly green fading in and out", breathCyc(pc("4dff9e 00b38a a6ffcf"), 3.6, .02)], ["volcano", "Volcano", "Slow lava, sudden eruptions", (t, dt, X) => { const s = Math.floor(t * 3 * X.sp()), f = t * 3 * X.sp() - s; return hash(s) > .85 ? mix([255, 220, 120], [255, 60, 0], f) : scale([255, 30, 0], .3 + .3 * noise(t * 1.5, 4)); }],
  ["siren", "Siren", "Red and blue sweep", (t, dt, X) => { const k = .5 + .5 * Math.sin(t * 5 * X.sp()); return mix([255, 0, 0], [0, 30, 255], smooth3(k)); }], ["jelly", "Jellyfish", "Soft pink and blue pulses", swell(pc("ff6ad5 6ab0ff c86aff"), 3, .65, 2.8)], ["matrixrain", "Code Rain", "Falling green code", (t, dt, X) => { const x = t * 5 * X.sp(), s = Math.floor(x); return scale(hash(s) > .8 ? [180, 255, 190] : [0, 255, 60], Math.pow(1 - (x - s), 1.6) * (.4 + .6 * hash(s + 9))); }],
  ["cathedral", "Stained Glass", "Deep jewel colors, slow", glide(pc("b00020 0028c8 00904a c88a00 6a009c"), 3.2, .5)], ["ufo", "Abduction", "Green beam with white flares", (t, dt, X) => { const p = (t * X.sp() / 4) % 1; return p > .86 ? mix([120, 255, 160], WHITE, (p - .86) / .14) : scale([40, 255, 90], .3 + .5 * ease(p / .86)); }],
  ["lofi", "Lo-fi Night", "Dusty purple and lamp glow", shimmer(pc("8a4bff ff8a3d 4a3bb0 ff6f61"), 7, .12)], ["bloodmoon", "Blood Moon", "Dark red eclipse", swell(pc("c00010 5a0008 ff2a00"), 5, .55, 6)], ["holo", "Hologram", "Foil shifting pink to mint", silk(pc("ff9af0 9affea b79aff fff29a"), 1.3)], ["finale", "Grand Finale", "Nonstop fireworks", (t, dt, X) => { const x = t * 2.6 * X.sp(), s = Math.floor(x), f = x - s; return f < .06 ? WHITE : scale(hsv(hash(s) * 360, 1, 1), Math.pow(1 - f, 1.4)); }],
].map(([id, n, d, fn]) => ({ id: "e_" + id, cat: "Epic", n, d, fn, bg: tileBg(fn) }));
BUILTIN_SCENES.push(...EPIC); SCENE_CATS.splice(2, 0, "Epic");
{ const o = document.createElement("option"); o.value = o.textContent = "Epic"; $("apCat").appendChild(o); }
renderSceneCats(); renderSceneGrid(); renderAll();

// ───────────────────────── keep the screen awake during a show ─────────────────────────
let wake = null;
async function keepAwake() { const want = !!driver && document.visibilityState === "visible" && $("awake").checked; if (want && !wake && navigator.wakeLock) { try { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => { wake = null; }); } catch { } } else if (!want && wake) { wake.release().catch(() => { }); wake = null; } }
$("awake").checked = load("awake", true); $("awake").onchange = e => { save("awake", e.target.checked); keepAwake(); };
setInterval(keepAwake, 4000);
