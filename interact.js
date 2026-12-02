// Pointer interaction with the room portrait: the character leans toward a
// nearby cursor (gaze), reacts to a tap on its body, and swings when dragged.
// Visuals reuse the existing pet-react wrapper / habit animations; gameplay
// rewards are delegated to game.js through hooks so this module owns no state.
(() => {
  if (!window.PointerEvent) return;
  const MAX_GAZE = 2.5;   // lean degrees while hovering nearby
  const MAX_DRAG = 12;    // swing degrees while dragged
  const GAZE_DIV = 40;    // viewBox units per lean degree (full lean ≈ one body width)
  const DRAG_DIV = 10;    // viewBox units per swing degree (full swing ≈ 1.2 body widths)
  const PAT_MOVE = 10;    // px tolerance for a tap (vs. a drag)
  const PAT_TIME = 500;   // ms tolerance for a tap

  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // mount(root, hooks) binds pointer behaviour to a persistent container
  // (#room-art). The inner <svg> may be rebuilt by render(); every handler
  // re-queries the current nodes, so no binding is lost.
  // hooks: active() -> bool, box() -> {x,y,w,h} in viewBox units,
  //        onPat() -> result|null, onDrag(power 0..1) -> void
  function mount(root, hooks) {
    if (!root) return () => {};
    const active = hooks.active || (() => false);
    const boxOf = hooks.box || (() => null);
    let raf = 0, pending = null;   // pending pointer position (screen px)
    let down = null;               // pointerdown record for tap detection
    let dragging = false;

    const actor = () => root.querySelector('.pet-react');
    const svgEl = () => root.querySelector('svg');

    function toSvg(cx, cy) {
      const svg = svgEl();
      if (!svg || !svg.getScreenCTM) return null;
      try {
        const pt = svg.createSVGPoint(); pt.x = cx; pt.y = cy;
        const m = svg.getScreenCTM();
        if (!m) return null;
        return pt.matrixTransform(m.inverse());
      } catch (_) { return null; }
    }
    function apply(deg, live) {
      const el = actor();
      if (!el) return;
      if (live) el.classList.add('live'); else el.classList.remove('live');
      el.style.transform = `rotate(${deg.toFixed(2)}deg)`;
    }
    function settle(deg) { // spring back with the CSS transition
      if (reduced()) return;
      apply(deg, false);
    }
    function frame() {
      raf = 0;
      if (!pending) return;
      const p = toSvg(pending[0], pending[1]);
      const b = boxOf();
      pending = null;
      if (!p || !b) return;
      const dx = p.x - (b.x + b.w / 2);
      if (dragging) {
        apply(clamp(dx / DRAG_DIV, -MAX_DRAG, MAX_DRAG), true);
      } else if (!reduced()) {
        apply(clamp(dx / GAZE_DIV, -MAX_GAZE, MAX_GAZE), true);
      }
    }
    function schedule(cx, cy) {
      pending = [cx, cy];
      if (!raf) raf = requestAnimationFrame(frame);
    }

    function onMove(e) {
      if (!active()) return;
      // A pressed pointer that moves past the tap tolerance starts a drag.
      if (down && !dragging && Math.hypot(e.clientX - down.x, e.clientY - down.y) > PAT_MOVE) dragging = true;
      schedule(e.clientX, e.clientY);
    }
    function onDown(e) {
      if (!active()) return;
      const b = boxOf();
      const p = toSvg(e.clientX, e.clientY);
      if (!b || !p) return;
      const inside = p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
      if (!inside) return;
      try { root.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      down = { x: e.clientX, y: e.clientY, t: Date.now() };
      dragging = false;
    }
    function onUp(e) {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      const moved = Math.hypot(dx, dy), held = Date.now() - down.t;
      const wasDrag = dragging;
      down = null; dragging = false;
      if (!wasDrag && moved <= PAT_MOVE && held <= PAT_TIME) {
        if (navigator.vibrate) { try { navigator.vibrate(8); } catch (_) { /* ignore */ } }
        if (hooks.onPat) hooks.onPat();
        settle(0);
        return;
      }
      if (wasDrag) {
        // Swing strength comes from the last applied angle: the further it was
        // pulled, the bigger the playful reaction on release.
        const el = actor();
        const m = el && el.style.transform && /rotate\(([-\d.]+)deg\)/.exec(el.style.transform);
        const power = m ? Math.abs(+m[1]) / MAX_DRAG : 0;
        settle(0);
        if (hooks.onDrag) hooks.onDrag(Math.min(1, power));
      }
    }
    function onCancel() {
      down = null; dragging = false; pending = null;
      settle(0);
    }
    function onLeave(e) {
      // pointerleave on the container ends a gaze; an active drag keeps its
      // capture and is resolved by pointerup/cancel instead.
      if (down) return;
      if (!root.contains(e.relatedTarget)) settle(0);
    }

    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onCancel);
    root.addEventListener('pointerleave', onLeave);
    return () => {
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onCancel);
      root.removeEventListener('pointerleave', onLeave);
    };
  }
  window.GameInteract = { mount };
})();
