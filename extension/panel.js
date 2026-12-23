import { HandPair, region } from './gesture.js';
import { FilesetResolver, HandLandmarker } from './vendor/vision_bundle.mjs';

const $ = id => document.getElementById(id);
const video = $('video'), overlay = $('overlay'), pair = new HandPair();
let paused = false, port = null;

/* ---------- link to the chess.com tab ---------- */
const fixedTab = Number(new URLSearchParams(location.search).get('tab')) || null; // used by tests
let linkId = 0;
async function link(retry = true) {
  const id = ++linkId;
  port?.disconnect(); port = null;
  const [tab] = fixedTab ? [await chrome.tabs.get(fixedTab)] : await chrome.tabs.query({ active: true, currentWindow: true });
  if (id !== linkId) return;
  if (!tab?.url?.startsWith('https://www.chess.com/')) { $('site').textContent = 'Open a game on chess.com to start.'; $('site').className = ''; return; }
  const p = port = chrome.tabs.connect(tab.id);
  p.onMessage.addListener(m => { $('site').textContent = m.board ? 'Connected to your board' : 'No board on this page yet'; $('site').className = m.board ? 'on' : ''; });
  p.onDisconnect.addListener(async () => {
    const missing = chrome.runtime.lastError; // tab was open before the extension was installed
    if (port !== p) return;
    port = null;
    if (missing && retry) {
      try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }); } catch { return; }
      if (id === linkId) link(false);
    }
  });
}
chrome.tabs.onActivated.addListener(() => link());
chrome.tabs.onUpdated.addListener((_, change) => { if (change.status === 'complete') link(); });
const send = message => { try { port?.postMessage(message); } catch { port = null; } };

/* ---------- camera ---------- */
function onHands(hands, worlds, t, aspect) {
  if (paused) return [];
  const active = pair.update(hands, worlds, t, aspect);
  for (const { id, main, hand } of active) send({ id, main, hand });
  return active;
}
// Steadies the drawn skeleton the same way as the cursor.
const drawn = [null, null];
function steady(lm, id) {
  const k = 1 - 0.6 * pair.main.smoothing, old = drawn[id];
  return drawn[id] = old ? lm.map((p, i) => ({ x: old[i].x + (p.x - old[i].x) * k, y: old[i].y + (p.y - old[i].y) * k })) : lm;
}
const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];
function draw(active, others) { // active = [{ id, lm, hand }]
  const w = overlay.width = video.videoWidth, h = overlay.height = video.videoHeight, g = overlay.getContext('2d');
  const R = region(pair.main.size, pair.main.center, w / h), x0 = R.x0 * w, x1 = R.x1 * w, y0 = R.y0 * h, y1 = R.y1 * h, c = (y1 - y0) / 6, u = h / 240;
  const dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r * u, 0, 7); g.fill(); };
  g.lineCap = g.lineJoin = 'round';
  g.fillStyle = '#1db5e614'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.strokeStyle = '#1db5e638'; g.lineWidth = u * 0.7; g.beginPath(); // the chess board, as your hand sees it
  for (let n = 1; n < 8; n++) { const x = x0 + (x1 - x0) * n / 8, y = y0 + (y1 - y0) * n / 8; g.moveTo(x, y0); g.lineTo(x, y1); g.moveTo(x0, y); g.lineTo(x1, y); }
  g.stroke();
  g.strokeStyle = '#1db5e6'; g.lineWidth = u * 2; g.beginPath(); // corner brackets
  for (const [x, y, dx, dy] of [[x0, y0, c, c], [x1, y0, -c, c], [x0, y1, c, -c], [x1, y1, -c, -c]]) { g.moveTo(x + dx, y); g.lineTo(x, y); g.lineTo(x, y + dy); }
  g.stroke();
  const bones = (lm, colour) => {
    g.strokeStyle = colour; g.lineWidth = u * 1.5; g.beginPath();
    for (const bone of BONES) bone.forEach((k, n) => g[n ? 'lineTo' : 'moveTo'](lm[k].x * w, lm[k].y * h));
    g.stroke();
  };
  for (const lm of others) bones(lm, '#ffffff40'); // seen, but not in control
  for (const { id, lm, hand } of active) {
    bones(lm, '#ffffffd9');
    g.fillStyle = '#fff'; for (const k of [12, 16, 20]) dot(lm[k].x * w, lm[k].y * h, 2);
    g.strokeStyle = g.fillStyle = id ? '#fff' : '#1db5e6'; g.lineWidth = u * 2; // the pinch: thumb tip to index tip
    g.beginPath(); g.moveTo(lm[4].x * w, lm[4].y * h); g.lineTo(lm[8].x * w, lm[8].y * h); g.stroke();
    for (const k of [4, 8]) dot(lm[k].x * w, lm[k].y * h, 3.5);
    g.beginPath(); g.arc(x1 - hand.x * (x1 - x0), y0 + hand.y * (y1 - y0), u * 4.5, 0, 7); g.stroke(); // where that puts the cursor
  }
}
// Fills as the fingers close, so it's easy to see how near you are to a grab.
function readout(lm) {
  const tracker = pair.trackers.find(tr => tr.pinched) ?? pair.main;
  const closed = lm ? Math.min(1, Math.max(0, (1 - tracker.ratio) / (1 - tracker.close))) : 0;
  document.querySelector('#meter i').style.transform = `scaleX(${closed})`;
  $('readout').className = !lm || paused ? 'none' : tracker.pinched ? 'pinched' : '';
  $('state').textContent = paused ? 'Paused' : !lm ? 'No hand' : tracker.pinched ? 'Holding' : tracker.fist ? 'Open your hand' : 'Open';
}
const FAST = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } };
const SAFE = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }; // much lighter on USB
let mode = FAST, hands = null, run = 0, lastFrame = 0, live = false, drops = 0;

function say(text, error = false) { $('camMsg').textContent = text; $('camMsg').className = error ? 'error' : ''; }
async function loadHands() {
  const files = await FilesetResolver.forVisionTasks('/vendor/wasm');
  const make = delegate => HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: '/vendor/hand_landmarker.task', delegate }, runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.3, minHandPresenceConfidence: 0.3, minTrackingConfidence: 0.3 });
  return make('GPU').catch(() => make('CPU'));
}
function release() {
  const wasLive = live; live = false;
  video.srcObject?.getTracks().forEach(t => t.stop()); video.srcObject = null;
  if (wasLive) { pair.reset(); send({ hand: null }); } // put any held piece back
}
// The camera or tracker stopped by itself: reconnect in the lighter mode.
function recover(why) {
  if (!live) return;
  console.warn('Camera restarted:', why);
  release(); mode = SAFE; drops++;
  say(`${why} Reconnecting…`, true);
  const id = ++run; setTimeout(() => { if (id === run) start(); }, Math.min(1000 * drops, 5000));
}
async function start() {
  const id = ++run;
  release();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: mode });
    if (id !== run) { stream.getTracks().forEach(t => t.stop()); return; }
    video.srcObject = stream;
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (id === run) recover('The camera disconnected.'); });
    await video.play();
    $('cam').style.aspectRatio = video.videoWidth / video.videoHeight;
  } catch (e) {
    if (id !== run) return;
    $('allow').hidden = e.name !== 'NotAllowedError';
    say(e.name === 'NotAllowedError' ? 'Chrome needs your permission to use the camera.'
      : e.name === 'NotReadableError' ? 'Another app may be using the camera. Close it and this will reconnect.'
      : e.name === 'NotFoundError' ? 'No camera found. Plug one in and this will connect.' : `Camera error: ${e.message}`, true);
    if (e.name !== 'NotAllowedError') { mode = SAFE; setTimeout(() => { if (id === run) start(); }, 3000); }
    return;
  }
  $('allow').hidden = true;
  if (!hands) {
    say('Loading hand tracking…');
    try { hands = await loadHands(); } catch (e) { console.error(e); if (id === run) say('Hand tracking failed to load. Reopen this panel to retry.', true); return; }
    if (id !== run) return;
  }
  live = true; lastFrame = performance.now();
  let n = 0, since = lastFrame, fps = 0;
  const frame = () => {
    if (id !== run || !live) return;
    const t = lastFrame = performance.now();
    try {
      const seen = hands.detectForVideo(video, t), aspect = video.videoWidth / video.videoHeight;
      const active = onHands(seen.landmarks, seen.worldLandmarks, t, aspect).filter(o => o.index >= 0 && seen.landmarks[o.index]);
      const count = active.length, used = active.map(o => o.index), lm = count > 0;
      for (const id of [0, 1]) if (!active.some(o => o.id === id)) drawn[id] = null;
      draw(active.map(o => ({ id: o.id, hand: o.hand, lm: steady(seen.landmarks[o.index], o.id) })), seen.landmarks.filter((_, i) => !used.includes(i))); readout(lm);
      n++; if (t - since > 1000) { fps = Math.round(n * 1000 / (t - since)); n = 0; since = t; }
      say((paused ? 'Paused' : lm ? (count > 1 ? 'Two controllers' : seen.landmarks.length > 1 ? 'Hand found, second hand waiting' : 'Hand found') : 'Show your hand to the camera') + (fps ? ` · ${fps} fps` : ''));
    } catch (e) {
      console.error(e); try { hands.close(); } catch { /* already broken */ }
      hands = null; recover('Hand tracking hit an error.'); return;
    }
    video.requestVideoFrameCallback(frame);
  };
  video.requestVideoFrameCallback(frame);
}
// Some cameras freeze without reporting it. Hidden panels legitimately get no frames, so don't count that time.
document.addEventListener('visibilitychange', () => { lastFrame = performance.now(); });
setInterval(() => { if (live && !document.hidden && performance.now() - lastFrame > 3000) recover('The camera stopped sending video.'); }, 500);

$('pause').onclick = () => { paused = !paused; document.body.classList.toggle('is-paused', paused); $('pause').classList.toggle('paused', paused); $('pause').querySelector('span').textContent = paused ? 'Resume' : 'Pause'; pair.reset(); send({ hand: null }); };
$('allow').onclick = () => chrome.tabs.create({ url: 'permission.html' }); // side panels can't show the camera prompt
chrome.runtime.onMessage.addListener(m => { if (m === 'camera-allowed') start(); });
$('size').oninput = () => { const reach = Number($('size').value); pair.each(tr => { tr.size = reach; }); chrome.storage.local.set({ reach }); };
$('smoothing').oninput = () => { const smoothing = Number($('smoothing').value); pair.each(tr => tr.setSmoothing(smoothing)); chrome.storage.local.set({ smoothing }); };
$('pinch').oninput = () => { const pinch = Number($('pinch').value); pair.each(tr => tr.setSensitivity(pinch)); chrome.storage.local.set({ pinch }); };
$('second').onchange = () => { pair.second = $('second').checked; chrome.storage.local.set({ second: pair.second }); };
const showValues = () => { for (const id of ['size', 'smoothing', 'pinch']) {
    const e = $(id), share = (e.value - e.min) / (e.max - e.min);
    $(id + 'Out').textContent = Math.round(e.value * 100) + '%';
    e.style.setProperty('--v', `calc(9px + (100% - 18px) * ${share})`); // fill up to the middle of the knob
  }
 };
for (const id of ['size', 'smoothing', 'pinch']) $(id).addEventListener('input', showValues);
// Moving the control box. The preview is mirrored, so dragging right lowers the camera x.
function moveBox(x, y) {
  const R = region(pair.main.size, { x, y }, video.videoWidth / video.videoHeight || 4 / 3);
  const center = { x: (R.x0 + R.x1) / 2, y: (R.y0 + R.y1) / 2 };
  pair.each(tr => { tr.center = center; });
}
const saveBox = () => chrome.storage.local.set({ center: pair.main.center });
let drag = null;
overlay.onpointerdown = e => { if (e.button === 0) { overlay.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, from: pair.main.center }; } };
overlay.onpointermove = e => {
  if (drag) moveBox(drag.from.x - (e.clientX - drag.x) / overlay.clientWidth, drag.from.y + (e.clientY - drag.y) / overlay.clientHeight);
};
overlay.onpointerup = overlay.onpointercancel = () => { if (drag) { drag = null; saveBox(); } };
overlay.onkeydown = e => {
  const step = { ArrowLeft: [0.02, 0], ArrowRight: [-0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
  if (step) { e.preventDefault(); moveBox(pair.main.center.x + step[0], pair.main.center.y + step[1]); saveBox(); }
};
$('center').onclick = () => { moveBox(0.5, 0.5); saveBox(); };
chrome.storage.local.get(['reach', 'smoothing', 'pinch', 'center', 'second', 'help']).then(({ reach, smoothing, pinch, center, second, help }) => {
  if (center) pair.each(tr => { tr.center = center; });
  if (second === false) $('second').checked = pair.second = false;
  if (reach) { pair.each(tr => { tr.size = reach; }); $('size').value = reach; }
  if (smoothing !== undefined) { pair.each(tr => tr.setSmoothing(smoothing)); $('smoothing').value = smoothing; }
  if (pinch !== undefined) { pair.each(tr => tr.setSensitivity(pinch)); $('pinch').value = pinch; }
  if (help === false) $('help').open = false;
  showValues();
  $('help').ontoggle = () => chrome.storage.local.set({ help: $('help').open });
});
globalThis.noHands = { // lets tests feed in hand positions
  pair, onHands, get tracker() { return pair.main; },
  onHand: (lm, t, aspect) => onHands(lm ? [lm] : [], null, t, aspect),
};
link(); start();
