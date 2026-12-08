/* THE BEAT CHAIN (28 Nov 2026, the chase heartbeat; the author: "the overlap of heartbeats that dont align is a issue", "swipes also have a beat").
 * Only on stops that carry "beat" (memory.json): {main, loop, swipe, mainDur, loopDur, swipeDur, beats, lines}. Their sound never overlaps:
 *   arriving: main, then its loop on the frame main ends (main is a whole number of loops, so the beat runs on), looping until a swipe;
 *   a swipe:  the sound waits for the loop's next beat (loopDur / beats), stops dead on it, the swipe starts on that beat,
 *             and on the swipe's last frame the next scene's main starts (if the next stop has a beat; otherwise the swipe is the end).
 *   another swipe before that main has begun: that main is dropped and the newest scene's main takes its place, on the same frame.
 * Everything is scheduled on the sound card's clock (as the crash's main to loop), never on timers. The picture moves at once as always.
 * The MP3s from After Effects begin with 1239 samples (48 kHz) of encoder silence: each file is played from there for its comp's length.
 * Costs nothing elsewhere: a memory with no beat stops is never touched. ?beat=0 turns it off.
 * ?chase=b or ?chase=c (29 Nov 2026, local, for the author to compare): stops that carry "beatB" (Astra's version) or "beatC" (B with the heartbeat)
 * play that instead; ?chase=d: "beatD", the live C comps with Ethel's voice off (the author's test, main and loop; swipe as C). An entry may carry its own pad (B's MP3s have no encoder silence: 0) and phase (where its beat falls after main starts). */
(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('beat') === '0') return;
  const P = 1239 / 48000, LEAD = .03, CUT = .004;   // LEAD: the soonest a beat can be scheduled; CUT: the 4 ms ramp that ends on the beat (no click)
  const ctx = () => { try { return window.SITTSound?.context?.(); } catch { return null; } };
  const bufs = new Map();
  function buf(url) { let p = bufs.get(url); if (!p) { p = fetch(url).then(r => r.arrayBuffer()).then(b => ctx().decodeAudioData(b)); p.catch(() => bufs.delete(url)); bufs.set(url, p); } return p; }
  const stopsOf = m => m?.stops || [], ALT = { b: 'beatB', c: 'beatC', d: 'beatD' }[new URLSearchParams(location.search).get('chase')];
  const beatOf = s => (ALT && s?.[ALT]) || s?.beat;   // the stop's chain entry (?chase=b: Astra's, ?chase=c: B with the heartbeat)
  let mem = null, has = false, cur = null, busy = false, freeAt = 0;   // cur: {k, B, t0, out, srcs, timers}; freeAt: when the last swipe ends
  function keep(k) {   // decoded ahead: this scene and its neighbours; the rest let go (phones)
    const S = stopsOf(mem), want = new Set();
    for (let i = k - 1; i <= k + 1; i++) { const B = beatOf(S[i]); if (B) for (const u of [B.main, B.loop, B.swipe]) { want.add(u); buf(u); } }
    if (cur) for (const u of [cur.B.main, cur.B.loop, cur.B.swipe]) want.add(u);
    for (const u of [...bufs.keys()]) if (!want.has(u)) bufs.delete(u);
  }
  const capEl = () => document.querySelector('.caption');
  function cap(l, on) { const el = capEl(), p = el?.querySelector('p'); if (!p) return;
    if (on) { p.textContent = l.text; el.classList.toggle('echo', !!l.echo); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }
    else if (p.textContent === l.text) el.classList.remove('on'); }
  function play(c, out, b, at, dur, loopLen, pad = P) { const s = c.createBufferSource(); s.buffer = b;
    if (loopLen) { s.loop = true; s.loopStart = pad; s.loopEnd = pad + loopLen; s.start(at, pad); } else s.start(at, pad, dur);
    s.connect(out); return s; }
  async function begin(k, at) {   // scene k: main at `at`, its loop on main's last frame
    const c = ctx(), B = beatOf(stopsOf(mem)[k]), m0 = mem, [mb, lb] = await Promise.all([buf(B.main), buf(B.loop)]);
    if (mem !== m0) return null;
    const out = c.createGain(); out.connect(c.destination);
    const t0 = Math.max(at, freeAt, c.currentTime + .02), srcs = [play(c, out, mb, t0, B.mainDur, 0, B.pad ?? P), play(c, out, lb, t0 + B.mainDur, 0, B.loopDur, B.pad ?? P)], timers = [];
    for (const l of B.lines || []) { timers.push(setTimeout(() => cap(l, true), Math.max(0, (t0 + l.t - c.currentTime) * 1000)));
      timers.push(setTimeout(() => cap(l, false), Math.max(0, (t0 + l.end - c.currentTime) * 1000))); }
    return { k, B, t0, out, srcs, timers };
  }
  function end(x, at, fade = 0) {   // silent from `at` (dead on it, or faded over `fade`)
    const g = x.out.gain; g.cancelScheduledValues(0); g.setValueAtTime(1, Math.max(ctx().currentTime, at - (fade || CUT))); g.linearRampToValueAtTime(0, at);
    for (const s of x.srcs) { try { s.stop(at + .05); } catch {} }
    for (const t of x.timers) clearTimeout(t);
    for (const l of x.B.lines || []) setTimeout(() => cap(l, false), Math.max(0, (at - ctx().currentTime) * 1000));
    setTimeout(() => { try { x.out.disconnect(); } catch {} }, Math.max(0, (at - ctx().currentTime) * 1000) + 300);
  }
  async function leave(x) {   // returns when the next main may start (the swipe's last frame)
    const c = ctx(), now = c.currentTime;
    if (x.t0 > now + LEAD) { end(x, now + LEAD); return x.t0; }   // its main had not begun: dropped; the newest takes its place on the same frame
    const beat = x.B.loopDur / (x.B.beats || 1), ph = x.B.phase || 0, b = x.t0 + ph + Math.ceil((now + LEAD - x.t0 - ph) / beat - 1e-6) * beat;
    const sb = await buf(x.B.swipe).catch(() => null), at = Math.max(b, c.currentTime + LEAD);   // (decoded ahead: no wait)
    end(x, at);
    if (sb) { const o = c.createGain(); o.connect(c.destination); play(c, o, sb, at, x.B.swipeDur, 0, x.B.pad ?? P); setTimeout(() => { try { o.disconnect(); } catch {} }, (at + x.B.swipeDur - c.currentTime) * 1000 + 300); }
    freeAt = at + (sb ? x.B.swipeDur : 0); return freeAt;
  }
  async function tick() {
    const W = window.SITTWorldState, T = W?.track, c = ctx();
    if (!W?.memory || !T || !c) return;
    if (W.memory !== mem) { if (cur) end(cur, c.currentTime + .4, .4); cur = null; mem = W.memory; has = stopsOf(mem).some(s => beatOf(s)); }
    if (!has || busy || c.state !== 'running') return;
    const k = T.holding ? null : (T.landing ?? Math.round(T.goal));
    if (k == null || (cur && cur.k === k)) return;
    keep(k);
    const B = beatOf(stopsOf(mem)[k]);
    busy = true;
    try {
      if (!cur) { if (B && Math.abs(T.s - k) < .25) cur = await begin(k, c.currentTime + .05); }   // into the chain from outside it: as the view arrives (as her voice does)
      else { const at = await leave(cur); cur = B ? await begin(k, at) : null; }
    } catch (e) { console.warn('beat:', e); cur = null; }
    busy = false;
  }
  setInterval(tick, 40);
  window.SITTBeat = { get cur() { return cur && { k: cur.k, t0: cur.t0 }; }, get freeAt() { return freeAt; } };   // (for testing)
})();
