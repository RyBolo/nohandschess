import { HandTracker, pinchRatio, region } from './gesture.js';
import { FilesetResolver, HandLandmarker } from './vendor/vision_bundle.mjs';

const $ = id => document.getElementById(id);
const video = $('video'), overlay = $('overlay'), tracker = new HandTracker();
let paused = false, port = null;

/* ---------- link to the chess.com tab ---------- */
const fixedTab = Number(new URLSearchParams(location.search).get('tab')) || null; // used by tests
let linkId = 0;
async function link(retry = true) {
  const id = ++linkId;
  port?.disconnect(); port = null;
  const [tab] = fixedTab ? [await chrome.tabs.get(fixedTab)] : await chrome.tabs.query({ active: true, currentWindow: true });
  if (id !== linkId) return;
  if (!tab?.url?.startsWith('https://www.chess.com/')) { $('site').textContent = 'Open a game on chess.com to start.'; return; }
  const p = port = chrome.tabs.connect(tab.id);
  p.onMessage.addListener(m => { $('site').textContent = m.board ? 'Connected to your board.' : 'No board on this page yet.'; });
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
const send = hand => { try { port?.postMessage({ hand }); } catch { port = null; } };

/* ---------- camera ---------- */
function onHand(landmarks, t, aspect) {
  const hand = paused ? null : tracker.update(landmarks, t, aspect);
  if (hand) send(hand);
}
const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];
function draw(lm) {
  const w = overlay.width = video.videoWidth, h = overlay.height = video.videoHeight, g = overlay.getContext('2d');
  const R = region(tracker.size, tracker.center, w / h), x0 = R.x0 * w, x1 = R.x1 * w, y0 = R.y0 * h, y1 = R.y1 * h, c = (y1 - y0) / 5;
  g.lineCap = g.lineJoin = 'round';
  g.fillStyle = '#1db5e61f'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.strokeStyle = '#1db5e6'; g.lineWidth = h / 90; g.beginPath(); // corner brackets
  for (const [x, y, dx, dy] of [[x0, y0, c, c], [x1, y0, -c, c], [x0, y1, c, -c], [x1, y1, -c, -c]]) { g.moveTo(x + dx, y); g.lineTo(x, y); g.lineTo(x, y + dy); }
  g.stroke();
  if (!lm) return;
  g.strokeStyle = '#fff'; g.lineWidth = h / 160; g.beginPath();
  for (const bone of BONES) bone.forEach((k, n) => g[n ? 'lineTo' : 'moveTo'](lm[k].x * w, lm[k].y * h));
  g.stroke();
  g.strokeStyle = g.fillStyle = '#1db5e6'; g.lineWidth = h / 90; // the pinch: thumb tip to index tip
  g.beginPath(); g.moveTo(lm[4].x * w, lm[4].y * h); g.lineTo(lm[8].x * w, lm[8].y * h); g.stroke();
  for (const k of [4, 8]) { g.beginPath(); g.arc(lm[k].x * w, lm[k].y * h, h / 55, 0, 7); g.fill(); }
}
// Fills as the fingers close, so it's easy to see how near you are to a grab.
function readout(lm, aspect) {
  const closed = lm ? Math.min(1, Math.max(0, (1 - pinchRatio(lm, aspect)) / (1 - tracker.close))) : 0;
  document.querySelector('#meter i').style.transform = `scaleX(${closed})`;
  $('readout').classList.toggle('pinched', tracker.pinched);
  $('state').textContent = paused ? 'Paused' : !lm ? 'No hand' : tracker.pinched ? 'Holding' : 'Open';
}
async function start() {
  const msg = $('camMsg');
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } });
    await video.play();
    $('cam').style.aspectRatio = video.videoWidth / video.videoHeight;
  } catch (e) {
    msg.className = 'error';
    $('allow').hidden = e.name !== 'NotAllowedError';
    msg.textContent = e.name === 'NotAllowedError' ? 'Chrome needs your permission to use the camera.'
      : e.name === 'NotReadableError' ? 'Another app is using the camera. Close it, then reopen this panel.'
      : e.name === 'NotFoundError' ? 'No camera found.' : `Camera error: ${e.message}`;
    return;
  }
  $('allow').hidden = true; msg.className = ''; msg.textContent = 'Loading hand tracking…';
  let hands;
  try {
    const files = await FilesetResolver.forVisionTasks('/vendor/wasm');
    const make = delegate => HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: '/vendor/hand_landmarker.task', delegate }, runningMode: 'VIDEO', numHands: 1 });
    hands = await make('GPU').catch(() => make('CPU'));
  } catch (e) { console.error(e); msg.className = 'error'; msg.textContent = 'Hand tracking failed to load. Reopen this panel to retry.'; return; }
  let n = 0, since = performance.now(), fps = 0;
  const frame = () => {
    const t = performance.now(), lm = hands.detectForVideo(video, t).landmarks[0];
    const aspect = video.videoWidth / video.videoHeight;
    onHand(lm, t, aspect); draw(lm); readout(lm, aspect);
    n++; if (t - since > 1000) { fps = Math.round(n * 1000 / (t - since)); n = 0; since = t; }
    msg.textContent = (paused ? 'Paused' : lm ? 'Hand found' : 'Show your hand to the camera') + (fps ? ` · ${fps} fps` : '');
    video.requestVideoFrameCallback(frame);
  };
  video.requestVideoFrameCallback(frame);
}

$('pause').onclick = () => { paused = !paused; $('pause').classList.toggle('paused', paused); $('pause').querySelector('span').textContent = paused ? 'Resume' : 'Pause'; tracker.reset(); send(null); };
$('allow').onclick = () => chrome.tabs.create({ url: 'permission.html' }); // side panels can't show the camera prompt
chrome.runtime.onMessage.addListener(m => { if (m === 'camera-allowed') start(); });
$('size').oninput = () => { tracker.size = Number($('size').value); chrome.storage.local.set({ reach: tracker.size }); };
$('smoothing').oninput = () => { tracker.setSmoothing(Number($('smoothing').value)); chrome.storage.local.set({ smoothing: tracker.smoothing }); };
const showValues = () => { for (const id of ['size', 'smoothing']) $(id + 'Out').textContent = Math.round($(id).value * 100) + '%'; };
for (const id of ['size', 'smoothing']) $(id).addEventListener('input', showValues);
// Moving the control box. The preview is mirrored, so dragging right lowers the camera x.
function moveBox(x, y) {
  const R = region(tracker.size, { x, y }, video.videoWidth / video.videoHeight || 4 / 3);
  tracker.center = { x: (R.x0 + R.x1) / 2, y: (R.y0 + R.y1) / 2 };
}
const saveBox = () => chrome.storage.local.set({ center: tracker.center });
let drag = null;
overlay.onpointerdown = e => { if (e.button === 0) { overlay.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, from: tracker.center }; } };
overlay.onpointermove = e => {
  if (drag) moveBox(drag.from.x - (e.clientX - drag.x) / overlay.clientWidth, drag.from.y + (e.clientY - drag.y) / overlay.clientHeight);
};
overlay.onpointerup = overlay.onpointercancel = () => { if (drag) { drag = null; saveBox(); } };
overlay.onkeydown = e => {
  const step = { ArrowLeft: [0.02, 0], ArrowRight: [-0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
  if (step) { e.preventDefault(); moveBox(tracker.center.x + step[0], tracker.center.y + step[1]); saveBox(); }
};
$('center').onclick = () => { moveBox(0.5, 0.5); saveBox(); };
chrome.storage.local.get(['reach', 'smoothing', 'center']).then(({ reach, smoothing, center }) => {
  if (center) tracker.center = center;
  if (reach) $('size').value = tracker.size = reach;
  if (smoothing !== undefined) { tracker.setSmoothing(smoothing); $('smoothing').value = smoothing; }
  showValues();
});
globalThis.noHands = { onHand, tracker }; // lets tests feed in hand positions
link(); start();
