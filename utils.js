"use strict";
const $ = id => document.getElementById(id);
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lerp = (a, b, k) => a + (b - a) * k;
const mix = (c1, c2, k) => [lerp(c1[0], c2[0], k), lerp(c1[1], c2[1], k), lerp(c1[2], c2[2], k)];
const scale = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
/* Browsers slow page timers to about one per second when the window is hidden, which froze the lights.
   Timers inside a Worker are not slowed, so the show loop and all Bluetooth pacing run from there. */
const CLOCK = (() => {
  try {
    const src = "const t={};onmessage=e=>{const[k,i,m]=e.data;if(k==='s')setTimeout(()=>postMessage(i),m);else t[i]=setInterval(()=>postMessage(i),m)}";
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" }))), cb = new Map(); let id = 1, dead = false;
    w.onmessage = e => { const c = cb.get(e.data); if (!c) return; if (!c.every) cb.delete(e.data); c.fn(); };
    w.onerror = () => { dead = true; for (const c of cb.values()) c.every ? setInterval(c.fn, c.every) : c.fn(); cb.clear(); };
    return { after(ms, fn) { if (dead) return setTimeout(fn, ms); cb.set(++id, { fn }); w.postMessage(["s", id, ms]); }, every(ms, fn) { if (dead) return setInterval(fn, ms); cb.set(++id, { fn, every: ms }); w.postMessage(["i", id, ms]); } };
  } catch { return { after: (ms, fn) => setTimeout(fn, ms), every: (ms, fn) => setInterval(fn, ms) }; }
})();
const sleep = ms => new Promise(r => CLOCK.after(Math.max(0, ms), r));
const save = (k, v) => localStorage.setItem("hx818." + k, JSON.stringify(v));
const load = (k, d) => { try { const v = localStorage.getItem("hx818." + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
function hsv(h, s, v) { h = ((h % 360) + 360) % 360 / 60; const i = Math.floor(h) % 6, f = h - Math.floor(h), p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i].map(x => x * 255); }
function rgb2hsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx]; }
const hueShift = (c, deg) => { const [h, s, v] = rgb2hsv(...c); return hsv(h + deg, s, v); };
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = c => "#" + c.map(x => Math.round(clamp(x, 0, 255)).toString(16).padStart(2, "0")).join("");
const fmtT = s => !isFinite(s) ? "0:00" : Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const noise = (t, seed = 0) => (Math.sin(t * 1.7 + seed) + Math.sin(t * 3.1 + seed * 2.3) * .5 + Math.sin(t * 5.9 + seed * 4.1) * .25) / 1.75 * .5 + .5;
const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const throttle = (fn, ms = 70) => { let t = 0, p = null, tm = null; return (...a) => { p = a; const n = Date.now();
  if (n - t >= ms) { t = n; fn(...p); p = null; } else if (!tm) tm = setTimeout(() => { tm = null; t = Date.now(); if (p) { fn(...p); p = null; } }, ms - (n - t)); }; };
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
