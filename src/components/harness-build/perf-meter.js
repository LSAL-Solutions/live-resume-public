// A frame meter for the landing, for checks on a phone: `?perf` shows it; `?perf=auto` also scrolls the story at a
// thumb's pace for eight seconds and then holds the run's numbers, so one screenshot reports them. It reads only what
// the build publishes on window (__hbTP, the story time) and the frame clock; nothing else changes.
export function mountPerfMeter(mode) {
  const el = document.createElement('div');
  el.setAttribute('data-hb-perf', '1');
  el.style.cssText = 'position:fixed;left:8px;top:60px;z-index:9;pointer-events:none;padding:6px 8px;border-radius:8px;background:rgba(26,36,48,0.86);color:#fff;font:400 11px/15px ui-monospace,Menlo,monospace;white-space:pre';
  document.body.appendChild(el);
  const auto = mode === 'auto';
  let prev = null, frames = [], shown = 0, run = null;
  const stats = (fr) => {
    const s = fr.slice().sort((a, b) => a - b), n = s.length;
    if (!n) return null;
    return { fps: (1000 * n / fr.reduce((a, b) => a + b, 0)).toFixed(1), p50: s[Math.floor(n * 0.5)].toFixed(1), p90: s[Math.floor(n * 0.9)].toFixed(1), long: fr.filter((f) => f > 50).length, n };
  };
  const line = (st, label) => st ? label + ' ' + st.fps + ' fps · p50 ' + st.p50 + ' · p90 ' + st.p90 + ' ms · long ' + st.long + ' / ' + st.n : label + ' …';
  const tick = (ts) => {
    if (prev != null) frames.push(ts - prev);
    prev = ts;
    if (auto) {
      if (!run && ts > 1500) run = { t0: ts, frames: [] };
      if (run && !run.done) {
        if (ts - run.t0 < 8000) { window.scrollBy(0, 12); if (frames.length) run.frames.push(frames[frames.length - 1]); }
        else run.done = stats(run.frames);
      }
    }
    if (ts - shown > 400) {
      shown = ts;
      const live = stats(frames.slice(-60));
      const vv = window.visualViewport;
      el.textContent = line(live, 'now') + '\n' + (auto ? (run && run.done ? line(run.done, 'run') : 'run …') + '\n' : '')
        + 'T ' + (+(window.__hbTP || 0)).toFixed(1) + 's · y ' + Math.round(window.scrollY) + ' · view ' + (vv ? Math.round(vv.height) : '?') + '/' + window.innerHeight + ' · dpr ' + window.devicePixelRatio;
      if (frames.length > 600) frames = frames.slice(-120);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
