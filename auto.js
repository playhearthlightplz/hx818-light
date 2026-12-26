"use strict";
/* Full Auto: no settings needed. For every song it writes a plan (colors, look and intensity for each part) from the
   song map, then runs the whole Music Sync tab by itself. With a mic or PC audio it decides live, by ear.
   Your own settings are kept safe and come back when it's switched off. */

PALETTES.holiday = { n: "Holiday lights", c: px("ff0000 00ff2a ffb000 ff2a00") };
{ const o = document.createElement("option"); o.value = "holiday"; o.textContent = "Holiday lights"; $("palette").appendChild(o); if (load("palette", "auto") === "holiday") $("palette").value = "holiday"; }

// color kits: [quiet parts, grooves, drops]. Few, strong colors per kit, so it stays clean
const KITS = {
  Hype: [["galaxy", "cyber", "neon"], ["ocean", "miami", "cyber"], ["vapor", "neon", "redblue"], ["ice", "toxic", "cyber"], ["aurora", "purplegreen", "neon"], ["galaxy", "miami", "fire"]],
  Dark: [["galaxy", "purplegreen", "blood"], ["ocean", "galaxy", "redblue"], ["ice", "blood", "cyber"], ["galaxy", "neon", "redblue"]],
  Bright: [["candy", "sunset", "miami"], ["aurora", "candy", "neon"], ["vapor", "miami", "sunset"], ["ice", "candy", "cyber"]],
  Groovy: [["aurora", "sunset", "miami"], ["ocean", "vapor", "neon"], ["galaxy", "toxic", "cyber"], ["vapor", "purplegreen", "neon"]],
  Chill: [["ocean", "vapor", "neon"], ["aurora", "galaxy", "miami"], ["ice", "aurora", "vapor"]],
  calm: [["ocean", "aurora", "aurora"], ["galaxy", "vapor", "vapor"], ["ice", "ocean", "ocean"], ["sunset", "gold", "sunset"]],
  cool: [["galaxy", "vapor", "miami"], ["vapor", "neon", "cyber"], ["ocean", "miami", "neon"], ["galaxy", "purplegreen", "cyber"]],
  warm: [["gold", "holiday", "holiday"], ["ice", "holiday", "fire"]],
  green: [["toxic", "candy", "rainbow"], ["ice", "toxic", "cyber"], ["aurora", "cyber", "rainbow"]],
};
const LOOKS = { punch: "Punch", dark: "Blackout hits", spin: "Color spin", gate: "Laser gate", wub: "Bass wobble", duo: "Two-tone", sing: "Sing-along glow", sparkle: "Starlight", rise: "Rising pulse" };
const AUTO_IDS = ["palette", "punch", "sens", "smooth", "floor", "maxB", "energy", "reactTo", "between", "drops", "strobe", "blackouts", "variety", "focus", "wallMotion", "autoDelay"];

const AUTO = {
  on: false, keep: null, look: null, lastKit: -1, liveAt: 0, liveSec: "", now: {}, shown: "",
  set(id, v) { // change a control without saving it as the user's own setting
    const el = $(id); if (el.type === "checkbox") { el.checked = v; return; } if (el.value === String(v)) return; el.value = v;
    const lab = $(id + "Val"); if (lab) lab.textContent = id === "energy" ? (v < 20 ? "Calm" : v < 42 ? "Easy" : v < 59 ? "Normal" : v < 82 ? "Big" : "Extreme") : TUNE[id] ? TUNE[id][1](+el.value) : v;
  },
  style(id) { if (style !== id) { style = id; R.sm = null; renderStyles(); } },
  start() {
    if (this.on) return; this.on = true; save("auto", true);
    this.keep = { style, groupMode, v: Object.fromEntries(AUTO_IDS.map(id => [id, grab($(id))])) };
    for (const [id, v] of Object.entries({ punch: 85, sens: 65, smooth: 12, floor: 5, maxB: 100, reactTo: "all", between: "glow", drops: true, strobe: false, blackouts: false, variety: false, focus: true, wallMotion: true, autoDelay: true })) this.set(id, v);
    groupMode = "spread"; renderGroupMode(); this.style("director"); this.liveAt = 0; this.liveSec = ""; M.mode = null; this.ui();
  },
  // give everything back; "except" is a control the user just moved, which keeps its new value
  stop(except) {
    if (!this.on) return; this.on = false; save("auto", false); this.look = null; this.finale = false; const k = this.keep; this.keep = null;
    if (k) { for (const [id, v] of Object.entries(k.v)) if (id !== except) this.set(id, v); this.style(k.style); groupMode = k.groupMode; renderGroupMode(); }
    if (typeof showRule === "function") showRule(); this.ui();
  },
  // ── the plan for one song ──
  plan(m) {
    const plays = (m.mem && m.mem.plays) || 0, rnd = seeded("auto" + m.key + plays), any = a => a[Math.floor(rnd() * a.length)]; // a new version of the show each time the song comes back
    const kits = KITS[m.calm ? "calm" : m.genreFam || m.feel] || KITS.Groovy; let kit = any(kits); if (kits.length > 1 && kit === this.lastKit) kit = kits[(kits.indexOf(kit) + 1) % kits.length]; this.lastKit = kit;
    const perBeat = l => l.t.length / Math.max(1, m.beats.length), kicks = perBeat(m.kicks), wubby = kicks < .35, busy = perBeat(m.notes) + perBeat(m.hats) > 1;
    const hotIdx = m.sections.map((s, i) => /Drop|Peak/.test(s.label) ? i : -1).filter(i => i >= 0), finale = hotIdx.length > 1 ? hotIdx[hotIdx.length - 1] : -1, memo = new Map(); let lastLook = "";
    const draw = pool => { const p = pool.filter(x => x !== lastLook); return lastLook = any(p.length ? p : pool); };
    return m.sections.map((s, i) => {
      const hot = /Drop|Peak/.test(s.label), soft = /Breakdown|Intro|Outro/.test(s.label), build = s.label === "Build-up", key = s.label + (s.theme ?? i);
      if (i !== finale && memo.has(key)) return memo.get(key); // a part that comes back looks the same, like a real show
      const arp = s.arp > .55 || busy;
      const pool = build ? ["rise"] : m.calm ? (soft ? ["sing", "sparkle"] : ["duo", "sing", "sparkle"]) : soft ? (arp ? ["sparkle", "sing"] : ["sing", "sparkle"])
        : hot ? [...(wubby ? ["wub", "wub", "dark"] : ["dark", "punch", "spin"]), ...(arp ? ["gate", "spin"] : ["punch"])] : [...(wubby ? ["wub", "duo"] : ["punch", "duo"]), ...(arp ? ["gate"] : ["duo"])];
      const p = i === finale ? { looks: ["spin", "dark"], pal: "rainbow", energy: 90, finale: true }
        : { looks: [draw(pool), draw(pool)], pal: kit[hot ? 2 : soft ? 0 : 1], energy: Math.round(m.calm ? 38 : soft ? 48 : build ? 62 : hot ? 72 + 10 * clamp(s.e) : 56 + 12 * clamp(s.e)) };
      memo.set(key, p); return p;
    });
  },
  run(now) {
    if (!this.on || !driver || driver.id !== "sync") return;
    const m = S.map;
    if (A.src === "music") {
      this.style("director"); if (!m || !m.kicks) { this.look = null; this.now = { part: "Listening", look: "Getting the song ready" }; return this.show(now); }
      m.autoPlan ||= this.plan(m);
      const i = Math.max(0, m.sections.indexOf(mapSectionAt(m, songNow()))), p = m.autoPlan[i], phrase = Math.max(0, S.barN || 0) >> 3;
      const look = p.looks[phrase % 2]; this.look = look; this.finale = !!p.finale; this.set("palette", p.pal); this.set("energy", p.energy);
      const nx = m.sections[i + 1], left = nx ? nx.start - songNow() : 0, nd = m.drops.find(d => d > songNow());
      this.now = { part: p.finale ? "Final drop" : S.sectionLabel, look: LOOKS[look], next: nd && nd - songNow() < 30 ? "Drop in " + Math.ceil(nd - songNow()) + " s" : nx && left < 16 ? nx.label.replace("!", "") + " in " + Math.ceil(left) + " s" : "", hot: /Drop|Peak/.test(S.sectionLabel) };
    } else this.live(now);
    this.show(now);
  },
  // ── no song map: choose by ear, only on a beat, and never too often ──
  live(now) {
    const sec = S.section, quiet = S.mood === "Chill" || S.mood === "Dreamy", hot = sec === "Drop!", age = now - this.liveAt, fresh = sec !== this.liveSec;
    if (!this.liveAt || hot && fresh || (fresh && age > 5000 || age > 24000) && S.beat || age > 32000) {
      this.liveAt = now; this.liveSec = sec;
      const other = a => { const b = a.filter(x => x !== style); return pickOne(b.length ? b : a); };
      this.style(sec === "Build-up" ? "burst" : sec === "Breakdown" ? other(["harmony", "liquid", "glitter"]) : hot ? other(["smart", "blackout", "lasers"]) : quiet ? other(["liquid", "harmony", "comets"]) : other(["smart", "ripple", "duel", "smart", "comets"]));
      const kits = KITS[{ Chill: "calm", Dreamy: "Chill", Happy: "Bright", Groovy: "Groovy", Euphoric: "Hype", Intense: "Dark" }[S.mood]] || KITS.Groovy; if (!this.kit || age > 24000 || hot) this.kit = pickOne(kits);
      this.set("palette", this.kit[hot ? 2 : sec === "Breakdown" ? 0 : 1]); this.set("energy", hot ? 80 : sec === "Breakdown" ? 45 : quiet ? 42 : 62); this.set("smooth", quiet ? 45 : 12);
    }
    const st = STYLES.find(s => s.id === style); this.look = null; this.now = { part: sec === "Drop!" ? "Drop!" : sec, look: st ? st.n.replace(/[^\w\s/&]/g, "").trim() : "", hot };
  },
  show(now) {
    if (now - (this.drawn || 0) < 200) return; this.drawn = now; const n = this.now, key = [n.part, n.look, n.next, $("palette").value, $("energy").value, DIR.form].join("|"); if (key === this.shown) return; this.shown = key;
    const pal = PALETTES[$("palette").value]; $("autoPart").textContent = n.part || "—"; $("autoLook").textContent = n.look || "—"; $("autoNext").textContent = n.next || "";
    $("autoPal").innerHTML = (pal.c || []).slice(0, 7).map(c => `<i style="background:${rgb2hex(c)}"></i>`).join("") + `<span>${esc(pal.n)}</span>`; $("autoMeter").style.width = $("energy").value + "%"; $("autoCard").classList.toggle("hot", !!n.hot);
  },
  ui() { document.body.classList.toggle("auto", this.on); $("autoBtn").setAttribute("aria-pressed", this.on); $("autoBtn").textContent = this.on ? "ON" : "OFF"; $("autoHint").textContent = this.on ? "Just play music. Colors, looks, energy, timing and motion all follow the song. Touch any setting below to take over." : "Turn this on and Lumen runs every setting for you."; this.shown = ""; if (!this.on) { $("autoPart").textContent = $("autoLook").textContent = "—"; $("autoNext").textContent = $("autoPal").innerHTML = ""; $("autoMeter").style.width = "0%"; $("autoCard").classList.remove("hot"); } },
};
$("autoBtn").onclick = () => {
  if (AUTO.on) { AUTO.stop(); toast("Full Auto off: your own settings are back"); return; }
  AUTO.start(); toast("⚡ Full Auto on");
  if (A.src === "screen" || driver && driver.id === "sync" && !(A.src === "music" && audio.paused)) return;
  if (A.src === "music" && !tracks.length) return toast("Full Auto is on. Choose your music folder and press play");
  startSync(); if (A.src === "music" && audio.paused) { if (cur < 0) setQueue(visibleTracks(), 0); else audio.play(); }
};
// touching a setting by hand means "I'll take it from here"
const takeOver = except => { AUTO.stop(except); toast("You're in control. Tap Full Auto to hand it back"); };
["input", "change"].forEach(ev => document.addEventListener(ev, e => { if (AUTO.on && e.isTrusted && (AUTO_IDS.includes(e.target.id) || e.target.dataset && e.target.dataset.var)) takeOver(e.target.id); }, true));
document.addEventListener("click", e => { if (AUTO.on && e.isTrusted && e.target.closest("#styles button,#presets .chip,#looks .chip,#useScripted,[data-gm],#palAdd,#palDel,#palRnd")) takeOver(); }, true);
AUTO.ui(); if (load("auto", true)) AUTO.start();
