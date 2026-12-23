"use strict";
/* More light families, on top of protocols.js. Frames come from published reverse-engineering projects:
   Govee      egold555/Govee-Reverse-Engineering, Beshelmek/govee_ble_lights
   BJ_LED     8none1/bj_led            iDeal LED   8none1/idealLED
   Zengge     8none1/lednetwf_ble      SP110E      mbullington gist, roslovets/SP110E
   LEDDMX     ninenine96/bt_light_control, chameleonbr/LED_UNION      LEDBLE  chameleonbr/LED_UNION
   Extra protocol fields used by app.js:
     svc     services this family normally uses (helps detection)
     encode  async (bytes, L) => bytes actually written (encryption, transport headers)
     keep    [ms, frame] keep-alive
     pixels  (flat rgb list, L) => frame, for lights whose LEDs can be set one by one */

const GOVEE_SVC = "00010203-0405-0607-0809-0a0b0c0d1910", GOVEE_CHR = "00010203-0405-0607-0809-0a0b0c0d2b11";
const IDEAL_CHR = "d44bc439-abfd-45a2-b575-925416129600";
SERVICES.push(0xffff, 0xee00, 0xeea0, GOVEE_SVC);
PREFERRED_CHARS.unshift(IDEAL_CHR, GOVEE_CHR);
PREFERRED_CHARS.push("0000ee01");
NAME_PREFIXES.push("Govee", "ihoment", "Minger", "GBK_", "GVH", "BJ_LED", "ISP-", "IDL-", "ULK-", "IOTB", "IOTWF", "SP1", "XROCKER", "LAMP", "Lamp", "Light", "Dream");

const pad = (a, n) => { const o = a.slice(0, n); while (o.length < n) o.push(0); return o; };
const sum8 = a => a.reduce((s, x) => s + x, 0) & 0xff;
const xor8 = a => a.reduce((s, x) => s ^ x, 0);
const ascii = s => [...s].map(c => c.charCodeAt(0));
const numbered = (n, from = 1) => Array.from({ length: n }, (_, i) => [i + from, "Pattern " + (i + from), "Numbered"]);

// ── Govee: 20 bytes, last one is the XOR of the rest ──
const gv = a => { const b = pad(a, 19); return [...b, xor8(b)]; };
const FX_GOVEE = [[0x00, "Govee sunrise"], [0x01, "Govee sunset"], [0x04, "Govee movie"], [0x05, "Govee dating"], [0x07, "Govee romantic"], [0x08, "Govee blinking"], [0x09, "Govee candlelight"], [0x0f, "Govee snowflake"]];
const goveeBase = {
  hwBright: true, fx: FX_GOVEE, svc: [GOVEE_SVC], keep: [2000, () => gv([0xaa, 0x01])],
  on: () => gv([0x33, 0x01, 0x01]), off: () => gv([0x33, 0x01, 0x00]),
  bright: v => gv([0x33, 0x04, Math.round(v * 2.54)]),
  effect: m => gv([0x33, 0x05, 0x04, m]),
};
PROTOCOLS.govee = { name: "Govee (classic strips)", ...goveeBase, rgb: (r, g, b) => gv([0x33, 0x05, 0x02, r, g, b]) };
PROTOCOLS.goveeseg = { name: "Govee (segmented / RGBIC)", ...goveeBase, rgb: (r, g, b) => gv([0x33, 0x05, 0x15, 0x01, r, g, b, 0, 0, 0, 0, 0, 0xff, 0x7f]) };

// ── BJ_LED / MohuanLED ──
PROTOCOLS.bj = { name: "BJ_LED / MohuanLED", hwBright: false, svc: ["ee00", "eea0"], chr: ["ee01"],
  fx: [[0, "7-color gradual"], [1, "Red fade"], [2, "Green fade"], [3, "Blue fade"], [4, "Yellow fade"], [5, "Cyan fade"], [6, "Purple fade"], [7, "White fade"], [8, "Red/green fade"], [9, "Red/blue fade"], [10, "Green/blue fade"],
    [11, "7-color fade"], [12, "7-color strobe"], [13, "Red strobe"], [14, "Green strobe"], [15, "Blue strobe"], [16, "Yellow strobe"], [17, "Cyan strobe"], [18, "Purple strobe"], [19, "White strobe"], [20, "7-color jump"], [21, "RGB jump"]],
  on: () => [0x69, 0x96, 0x02, 0x01, 0x01], off: () => [0x69, 0x96, 0x02, 0x01, 0x00],
  rgb: (r, g, b) => [0x69, 0x96, 0x05, 0x02, r, g, b],
  effect: (m, s) => [0x69, 0x96, 0x03, 0x03, m, Math.max(1, Math.round(10 - s * .09))] };

// ── iDeal LED: 16-byte blocks, AES-128-ECB with the vendor app's fixed key ──
const IDEAL_KEY = new Uint8Array([0x34, 0x52, 0x2a, 0x5b, 0x7a, 0x6e, 0x49, 0x2c, 0x08, 0x09, 0x0a, 0x9d, 0x8d, 0x2a, 0x23, 0xf8]);
let idealKey = null;
async function idealEncode(bytes) {
  // Web Crypto has no ECB; for a single block, CBC with a zero IV gives the same first 16 bytes
  idealKey ||= crypto.subtle.importKey("raw", IDEAL_KEY, "AES-CBC", false, ["encrypt"]);
  const out = await crypto.subtle.encrypt({ name: "AES-CBC", iv: new Uint8Array(16) }, await idealKey, new Uint8Array(pad(bytes, 16)));
  return new Uint8Array(out).slice(0, 16);
}
const ideal = { svc: ["fff0"], chr: [IDEAL_CHR], encode: idealEncode };
PROTOCOLS.ideal2 = { name: "iDeal LED (strips, curtains)", hwBright: false, ...ideal,
  fx: Array.from({ length: 10 }, (_, i) => [i, "iDeal pattern " + (i || 10)]),
  on: () => [0x05, ...ascii("TURN"), 1], off: () => [0x05, ...ascii("TURN"), 0],
  rgb: (r, g, b) => [0x0f, ...ascii("SGLS"), 0, 0, 100, 50, r, g, b, r, g, b, 100],
  effect: (m, s, L) => [0x0a, ...ascii("MULT"), m, 0, 100, s, 7, Math.max(5, Math.round(L.cfg.bright))] };
PROTOCOLS.ideal1 = { name: "iDeal LED (trees)", hwBright: true, ...ideal, fx: [],
  on: () => [0x06, ...ascii("LEDON")], off: () => [0x06, ...ascii("LEDOFF")],
  rgb: (r, g, b) => [0x07, ...ascii("COLO"), g, r, b],
  bright: v => [0x06, ...ascii("LIGHT"), Math.max(1, Math.round(v))],
  effect: () => null };

// ── Zengge / LEDnetWF / Surplife: every command is wrapped in a numbered transport packet ──
const zgEncode = (bytes, L) => { const n = bytes.length; L.seq = ((L.seq || 0) + 1) & 0xff; return new Uint8Array([0x00, L.seq, 0x80, 0x00, n >> 8, n & 0xff, n + 1, 0x0b, ...bytes]); };
const cks = a => [...a, sum8(a)];
const zg = { hwBright: false, fx: [], svc: ["ffff"], chr: ["ff01"], encode: zgEncode, effect: () => null };
PROTOCOLS.zengge = { name: "Zengge / LEDnetWF (new)", ...zg,
  on: () => cks([0x3b, 0x23, 0, 0, 0, 0, 0, 0, 0, 0x32, 0, 0]), off: () => cks([0x3b, 0x24, 0, 0, 0, 0, 0, 0, 0, 0x32, 0, 0]),
  rgb: (r, g, b) => { const [h, s, v] = rgb2hsv(r, g, b), hs = Math.round(h) << 7 | Math.round(s * 100); return cks([0x3b, 0xa1, hs >> 8 & 0xff, hs & 0xff, Math.round(v * 100), 0, 0, 0, 0, 0, 0, 0]); } };
PROTOCOLS.zenggeold = { name: "Zengge / LEDnetWF (classic)", ...zg,
  on: () => cks([0x71, 0x23, 0x0f]), off: () => cks([0x71, 0x24, 0x0f]),
  rgb: (r, g, b) => cks([0x31, r, g, b, 0x00, 0xf0, 0x0f]) };

// ── SP110E / SP105E addressable controllers ──
PROTOCOLS.sp110e = { name: "SP110E / SP105E (addressable)", hwBright: true, svc: ["ffe0"], fx: numbered(120),
  init: () => [[0x01, 0xb7, 0xe3, 0xd5]],
  on: () => [0xfa, 0x0e, 0xc7, 0xaa], off: () => [0xb0, 0x4f, 0xc2, 0xab],
  rgb: (r, g, b) => [r, g, b, 0x1e], bright: v => [Math.round(v * 2.55), 0, 0, 0x2a],
  effect: (m, s) => [[m, 0, 0, 0x2c], [Math.round(s * 2.55), 0, 0, 0x03]], speed: s => [Math.round(s * 2.55), 0, 0, 0x03] };

// ── LEDDMX / LEDBLE: after connecting they expect a hello with the factory code and the time ──
const hello = () => { const d = new Date(); return [300, [0x2a, 0x02, 0xa1, 0x23, 0x45, 0x67, ((d.getDay() + 6) % 7) << 5 | d.getHours(), d.getMinutes(), 0xaf]]; };
PROTOCOLS.leddmx = { name: "LEDDMX (addressable)", hwBright: true, svc: ["ffe0"], fx: numbered(210), init: hello,
  on: () => [0x7b, 0xff, 0x04, 0x03, 0xff, 0xff, 0xff, 0xff, 0xbf], off: () => [0x7b, 0xff, 0x04, 0x02, 0xff, 0xff, 0xff, 0xff, 0xbf],
  rgb: (r, g, b) => [0x7b, 0xff, 0x07, r, g, b, 0x00, 0xff, 0xbf],
  bright: v => [0x7b, 0xff, 0x01, Math.floor(v * 32 / 100), v, 0x00, 0xff, 0xff, 0xbf],
  effect: (m, s) => [[0x7b, 0xff, 0x03, m, 0xff, 0xff, 0xff, 0xff, 0xbf], [0x7b, 0xff, 0x02, s, 0xff, 0x00, 0xff, 0xff, 0xbf]],
  speed: s => [0x7b, 0xff, 0x02, s, 0xff, 0x00, 0xff, 0xff, 0xbf] };
PROTOCOLS.ledble = { name: "LEDBLE / LEDStage", hwBright: true, svc: ["ffe0"], init: hello, fx: FX_ELK,
  on: () => [0x7e, 0xff, 0x04, 0x01, 0x00, 0xff, 0xff, 0x00, 0xef], off: () => [0x7e, 0xff, 0x04, 0x00, 0x00, 0xff, 0xff, 0x00, 0xef],
  rgb: (r, g, b) => [0x7e, 0xff, 0x05, 0x03, r, g, b, 0xff, 0xef],
  bright: v => [0x7e, 0xff, 0x01, v, 0x00, 0xff, 0xff, 0xff, 0xef],
  effect: (m, s) => [[0x7e, 0xff, 0x03, m, 0x03, 0xff, 0xff, 0xff, 0xef], [0x7e, 0xff, 0x02, s, 0x00, 0xff, 0xff, 0xff, 0xef]],
  speed: s => [0x7e, 0xff, 0x02, s, 0x00, 0xff, 0xff, 0xff, 0xef] };

// services the original families use, so the setup test can try likely ones first
const SVC_OF = { melk: ["fff0"], melk2: ["fff0"], melkg: ["fff0"], elk: ["fff0"], ks03: ["afd0"], ks03b: ["afd0"], ks14: ["afd0"], triones: ["ffd5", "ffd0"] };
for (const [k, v] of Object.entries(SVC_OF)) PROTOCOLS[k].svc = v;

// ── WLED over Wi-Fi: every LED can have its own color ──
// A small stand-in "device" lets the rest of the app treat it like any Bluetooth light.
PROTOCOLS.wled = { name: "WLED (Wi-Fi, every LED separate)", hwBright: true, svc: ["wled"], order: null,
  fx: [[2, "Breathe"], [3, "WLED wipe"], [8, "7-color gradual"], [9, "Rainbow cycle"], [10, "WLED scan"], [11, "WLED dual scan"], [13, "WLED theater"], [14, "WLED rainbow theater"], [15, "7-color running"], [20, "Sparkle"], [23, "7-color strobe"],
    [28, "Rainbow chase"], [42, "WLED fireworks"], [43, "WLED rain"], [45, "WLED fire flicker"], [63, "WLED pride"], [64, "WLED juggle"], [66, "WLED fire 2012"], [67, "WLED color waves"], [76, "WLED meteor"], [101, "WLED pacifica"]],
  on: () => [1, 1], off: () => [1, 0], rgb: (r, g, b) => [2, r, g, b], bright: v => [3, Math.max(1, Math.round(v * 2.55))],
  effect: (m, s) => [4, m, Math.round(s * 2.55)], pixels: flat => [5, ...flat] };
class WledDevice {
  constructor(ip, name) { this.ip = ip; this.id = "wled:" + ip; this.name = name || "WLED " + ip; this.leds = 30; this.h = [];
    const self = this; this.gatt = { connected: false, async connect() { await self.info(); self.gatt.connected = true; return self; }, disconnect() { if (!self.gatt.connected) return; self.gatt.connected = false; self.h.forEach(f => f()); } }; }
  addEventListener(e, f) { this.h.push(f); }
  async http(path, body) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 2500);
    try {
      // targetAddressSpace lets Chrome reach a home-network address from this https page (it asks you first)
      const r = await fetch(`http://${this.ip}/json/${path}`, { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: body ? { "Content-Type": "application/json" } : undefined, signal: c.signal, targetAddressSpace: "local" });
      if (!r.ok) throw new Error("HTTP " + r.status); return await r.json();
    } finally { clearTimeout(t); }
  }
  async info() { const i = await this.http("info"); this.leds = (i.leds && i.leds.count) || 30; if (i.name) this.name = i.name; }
  async getPrimaryServices() { const dev = this;
    const ch = { uuid: "wled-http", service: { uuid: "wled-http" }, properties: { write: true, writeWithoutResponse: false }, writeValueWithResponse: d => dev.write([...d]), writeValue: d => dev.write([...d]) };
    return [{ uuid: "wled", getCharacteristics: async () => [ch] }]; }
  async write(b) {
    let s;
    if (b[0] === 1) s = { on: !!b[1] };
    else if (b[0] === 2) s = { on: true, transition: 0, seg: { fx: 0, frz: false, col: [[b[1], b[2], b[3]]] } };
    else if (b[0] === 3) s = { bri: b[1], transition: 0 };
    else if (b[0] === 4) s = { on: true, seg: { fx: b[1], sx: b[2], pal: 11, frz: false } };
    else { const n = (b.length - 1) / 3, i = []; for (let k = 0; k < n; k++) i.push(Math.floor(k * this.leds / n), Math.floor((k + 1) * this.leds / n), b.slice(1 + k * 3, 4 + k * 3).map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase()); s = { on: true, transition: 0, seg: { i } }; }
    try { await this.http("state", s); this.fails = 0; } catch (e) { if (++this.fails >= 5) { this.fails = 0; this.gatt.disconnect(); } throw e; }
  }
}
const validHost = h => /^(\d{1,3}(\.\d{1,3}){3}|[a-z0-9-]+\.local|localhost)(:\d{1,5})?$/i.test(h);

// ── Taught lights: the person types the bytes, RR GG BB / LL are filled in ──
function taughtProto(d) {
  const parse = (tpl, v = {}) => { if (!tpl || !tpl.trim()) return null;
    const b = tpl.trim().split(/[\s,]+/).map(t => { const k = t.toUpperCase(); return k in v ? v[k] : parseInt(t, 16) & 0xff; });
    return d.check === "xor" ? [...b, xor8(b)] : d.check === "sum" ? [...b, sum8(b)] : b; };
  const p = { name: d.name + " (taught)", taught: true, hwBright: !!(d.bright && d.bright.trim()), fx: [], svc: d.svc ? [d.svc.toLowerCase()] : [],
    on: () => parse(d.on), off: () => parse(d.off) || parse(d.rgb, { RR: 0, GG: 0, BB: 0 }), rgb: (r, g, b) => parse(d.rgb, { RR: r, GG: g, BB: b }), effect: () => null };
  if (p.hwBright) p.bright = v => parse(d.bright, { LL: Math.round(v * (d.bmax || 100) / 100) });
  if (d.init && d.init.trim()) p.init = () => [parse(d.init)];
  return p;
}
function checkTaught(d) {
  const ok = (t, need = []) => { const w = (t || "").trim().split(/[\s,]+/); return w.every(x => /^[0-9a-f]{1,2}$/i.test(x) || /^(RR|GG|BB|LL)$/i.test(x)) && need.every(n => w.some(x => x.toUpperCase() === n)); };
  if (!d.name) return "Give it a name"; if (!ok(d.rgb, ["RR", "GG", "BB"])) return "The color command needs RR, GG and BB in it, and only hex bytes otherwise";
  for (const k of ["on", "off", "bright", "init"]) if (d[k] && d[k].trim() && !ok(d[k], k === "bright" ? ["LL"] : [])) return `Check the “${k}” command: hex bytes only${k === "bright" ? ", with LL for the level" : ""}`;
  if (d.svc && !/^[0-9a-f]{4}$|^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(d.svc)) return "The service should be 4 hex digits (like fff0) or a full UUID"; return null;
}
let taught = load("taught", {});
for (const [k, d] of Object.entries(taught)) { PROTOCOLS[k] = taughtProto(d); if (d.svc) SERVICES.push(d.svc.length === 4 ? parseInt(d.svc, 16) : d.svc.toLowerCase()); }

// ── recognising a light ──
const shortSvc = u => { u = String(u || "").toLowerCase(); return /^0000[0-9a-f]{4}-0000-1000/.test(u) ? u.slice(4, 8) : u; };
function guessProto(name, charUuid, svcUuid) {
  name = name || ""; const s = shortSvc(svcUuid), c = String(charUuid || "").toLowerCase();
  if (s === "wled-http" || c === "wled-http") return "wled";
  for (const [k, d] of Object.entries(taught)) if (d.match && name.toLowerCase().startsWith(d.match.toLowerCase())) return k;
  if (c === GOVEE_CHR || /^(Govee|ihoment|Minger|GBK_|GVH)/i.test(name)) return /H?(6053|6072|6102|6199)/i.test(name) ? "goveeseg" : "govee";
  if (c === IDEAL_CHR || /^(ISP|IDL|ULK)-/i.test(name)) return /^(IDL|ULK)-/i.test(name) ? "ideal1" : "ideal2";
  if (/^BJ_LED/i.test(name) || shortSvc(c) === "ee01") return "bj";
  if (/^(LEDnetWF|IOTWF|IOTB)/i.test(name) || s === "ffff") return "zengge";
  if (/^KS14/i.test(name)) return "ks14";
  if (/^KS\d\d~/i.test(name) || s === "afd0" || c.startsWith("0000afd1")) return "ks03";
  if (/^MELK-?OA2/i.test(name)) return "melk2";
  if (/^MELK|^HX/i.test(name)) return "melk";
  if (/^ELK|^BLEDOM/i.test(name)) return "elk";
  if (/^LED[ -]?DMX/i.test(name)) return "leddmx";
  if (/^SP1\d\d/i.test(name)) return "sp110e";
  if (s === "ffd5" || s === "ffd0" || c.startsWith("0000ffd9") || /^Triones|^LEDBlue|^Dream|^QHM/i.test(name)) return "triones";
  if (s === "ffe0") return /^LED/i.test(name) ? "ledble" : "sp110e";
  return s === "fff0" ? "elk" : "melk";
}
const KNOWN_NAME = /^(MELK|HX|ELK|BLEDOM|KS\d\d|Govee|ihoment|Minger|GBK_|GVH|BJ_LED|ISP-|IDL-|ULK-|LEDnetWF|IOTWF|IOTB|Triones|QHM|LEDBLE|LED[ -]?DMX|SP1\d\d|WLED)/i;
// order for the "find the right settings" test: best guess, then families that use this channel's service, then the rest
function testOrder(l) {
  const list = [];
  for (const ch of l.writables) { const s = shortSvc(ch.service.uuid), g = guessProto(l.device.name, ch.uuid, ch.service.uuid);
    for (const [p, P] of Object.entries(PROTOCOLS)) { if (p === "wled") continue;
      const fit = (P.svc || []).some(x => shortSvc(x) === s), chr = !P.chr || P.chr.some(x => shortSvc(ch.uuid) === shortSvc(x));
      const nr = ch.properties.writeWithoutResponse, wr = ch.properties.write, rank = (p === g ? 0 : fit && chr ? 1 : fit ? 2 : 4);
      if (nr) list.push({ ch, p, m: "noresp", rank }); if (wr) list.push({ ch, p, m: "resp", rank: rank + (nr ? 3 : 0) }); } }
  return list.sort((a, b) => a.rank - b.rank);
}
