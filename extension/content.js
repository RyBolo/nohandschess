// Turns hand positions from the side panel into mouse input on the chess.com board.
// Input only: it never suggests, checks or chooses a move.
(() => {
  if (window.__noHandsChess) return;
  window.__noHandsChess = true;

  const make = css => { const e = document.createElement('div'); e.style.cssText = 'position:fixed;pointer-events:none;display:none;box-sizing:border-box;' + css; document.documentElement.append(e); return e; };
  // One cursor per hand: blue, and white for the second controller.
  const cursors = ['#1db5e6', '#fff'].map(colour => ({ colour,
    box: make(`z-index:2147483646;border:3px solid ${colour};border-radius:6px;background:${colour}26;box-shadow:inset 0 0 0 1px #0007;`),
    dot: make(`z-index:2147483647;width:26px;height:26px;margin:-13px 0 0 -13px;border:3px solid ${colour};border-radius:50%;box-shadow:0 0 0 1.5px #000a, inset 0 0 0 1.5px #000a;transition:transform .12s ease-out;`),
    goal: null, shown: null, lastTick: 0, ticking: false, main: false }));
  let held = null; // what is being dragged, and by which hand, between pinch and release

  const board = () => [...document.querySelectorAll('wc-chess-board')].find(b => b.offsetWidth > 100);
  function geometry(b) {
    const r = b.getBoundingClientRect(), q = r.width / 8, flipped = b.classList.contains('flipped');
    return { r, q, flipped,
      cell: p => ({ c: Math.min(7, Math.max(0, Math.floor((p.x - r.left) / q))), r: Math.min(7, Math.max(0, Math.floor((p.y - r.top) / q))) }),
      center: s => ({ x: r.left + (s.c + 0.5) * q, y: r.top + (s.r + 0.5) * q }) };
  }
  // On-screen cells of the pieces you may pick up: your own colour, or both when analysing.
  function pieces(b, g) {
    const both = location.pathname.includes('/analysis'), mine = g.flipped ? 'b' : 'w', out = [];
    for (const e of b.querySelectorAll('.piece')) {
      const sq = e.className.match(/square-(\d)(\d)/), colour = e.className.match(/\b([wb])[pnbrqk]\b/)?.[1];
      if (!sq || (!both && colour !== mine)) continue;
      const f = sq[1] - 1, k = sq[2] - 1;
      out.push(g.flipped ? { c: 7 - f, r: k } : { c: f, r: 7 - k });
    }
    return out;
  }
  // Is something (a promotion picker or popup) in front of the board here?
  function covered(b, p) {
    const e = document.elementFromPoint(p.x, p.y);
    return !!e && (!b.contains(e) || !!e.closest('[class*="promotion"]'));
  }
  function aim(b, g, p, id) { // the cell a pinch or release would use
    if (held && held.id !== id) return null; // the other hand is mid-move
    if (held) { // stay on the current square until clearly past its edge
      const last = held.over && g.center(held.over);
      if (last && Math.max(Math.abs(p.x - last.x), Math.abs(p.y - last.y)) < 0.62 * g.q) return held.over;
      return held.over = g.cell(p);
    }
    let best = null, reach = 0.85 * g.q; // forgiving pick-up: nearest piece within reach
    for (const s of pieces(b, g)) { const c = g.center(s), d = Math.hypot(c.x - p.x, c.y - p.y); if (d < reach) { reach = d; best = s; } }
    return best;
  }

  function fire(kind, p, buttons, target) {
    const e = target || document.elementFromPoint(p.x, p.y); if (!e) return null;
    const o = { clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y, bubbles: true, cancelable: true, composed: true,
      button: 0, buttons, pointerId: 1, isPrimary: true, pointerType: 'mouse', detail: kind === 'move' ? 0 : 1 };
    if (kind !== 'click') e.dispatchEvent(new PointerEvent('pointer' + kind, o));
    e.dispatchEvent(new MouseEvent(kind === 'click' ? 'click' : 'mouse' + kind, o));
    return e;
  }
  function down(b, g, p, id) {
    if (held) return;
    if (covered(b, p)) { held = { id, popup: true, target: fire('down', p, 1) }; return; }
    const s = aim(b, g, p, id); if (!s) return;
    const c = g.center(s); fire('move', c, 0); held = { id, from: s, target: fire('down', c, 1) };
  }
  function up(b, g, p, id, cancelled) {
    if (held?.id !== id) return;
    const over = held.popup || cancelled ? null : aim(b, g, p, id), h = held; held = null;
    if (h.popup) { if (!p) return; const e = document.elementFromPoint(p.x, p.y); fire('up', p, 0); if (e === h.target && !cancelled) fire('click', p, 0); return; }
    const c = g.center(cancelled ? h.from : over);
    fire('move', c, 1); fire('up', c, 0);
    setTimeout(() => deselect(h.from), 150);
  }
  // A refused drop leaves the piece selected, and a later pinch could then move it. Click it once more to clear that.
  function deselect(from) {
    const b = board(); if (held || !b || !b.querySelector('.hint, .capture-hint')) return;
    const g = geometry(b), c = g.center(from);
    if (covered(b, c) || !pieces(b, g).some(s => s.c === from.c && s.r === from.r)) return;
    fire('down', c, 1); fire('up', c, 0);
  }
  function hide(cur) { cur.goal = cur.shown = null; cur.box.style.display = cur.dot.style.display = 'none'; }

  // The camera is slower than the screen, so glide towards the latest hand position on every screen refresh.
  const GLIDE_MS = 25;
  function glideTo(cur, p) {
    cur.goal = p; cur.shown ??= { ...p };
    if (!cur.ticking) { cur.ticking = true; cur.lastTick = performance.now(); requestAnimationFrame(now => tick(cur, now)); }
  }
  function tick(cur, now) {
    const { goal, shown } = cur;
    if (!goal) { cur.ticking = false; return; }
    const k = 1 - Math.exp(-Math.max(0, now - cur.lastTick) / GLIDE_MS); cur.lastTick = now;
    shown.x += (goal.x - shown.x) * k; shown.y += (goal.y - shown.y) * k;
    cur.dot.style.left = shown.x + 'px'; cur.dot.style.top = shown.y + 'px';
    // The page has one mouse: it follows the hand holding a piece, otherwise the priority hand.
    if (held ? cursors[held.id] === cur : cur.main) fire('move', shown, held ? 1 : 0);
    if (Math.hypot(goal.x - shown.x, goal.y - shown.y) > 0.2) requestAnimationFrame(n => tick(cur, n)); else cur.ticking = false;
  }

  function onHand(h, id = 0, main = true) {
    const b = board();
    if (!b) { held = null; cursors.forEach(hide); return false; }
    const g = geometry(b), cur = cursors[id];
    if (!h) { if (held) up(b, g, null, held.id, true); cursors.forEach(hide); return true; } // paused or closed
    if (h.event === 'lost') { up(b, g, null, id, true); hide(cur); return true; }
    cur.main = main;
    const p = { x: g.r.left + h.x * (g.r.width - 1), y: g.r.top + h.y * (g.r.height - 1) };
    if (h.event === 'down') down(b, g, p, id);
    else if (h.event === 'up') up(b, g, p, id);
    cur.dot.style.display = 'block'; glideTo(cur, p); cur.dot.style.transform = h.pinched ? 'scale(.55)' : 'none'; // closes like the pinch, without hiding the piece
    const s = held?.popup || (!held && covered(b, p)) ? null : aim(b, g, p, id);
    cur.box.style.display = s ? 'block' : 'none';
    if (s) { const c = g.center(s); Object.assign(cur.box.style, { left: c.x - g.q / 2 + 'px', top: c.y - g.q / 2 + 'px', width: g.q + 'px', height: g.q + 'px' }); }
    return true;
  }

  chrome.runtime.onConnect.addListener(port => {
    let last = null;
    const tell = ok => { if (ok !== last) port.postMessage({ board: last = ok }); };
    tell(!!board());
    port.onMessage.addListener(m => tell(onHand(m.hand, m.id, m.main)));
    port.onDisconnect.addListener(() => onHand(null)); // panel closed: put the piece back
  });
})();
