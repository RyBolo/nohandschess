import { HandTracker, region } from './gesture.js';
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
function draw(lm) {
  const w = overlay.width = video.videoWidth, h = overlay.height = video.videoHeight, g = overlay.getContext('2d'), R = region(tracker.size);
  g.lineWidth = 4; g.strokeStyle = '#ffc83d'; g.fillStyle = '#fff';
  g.strokeRect(R.x0 * w, R.y0 * h, (R.x1 - R.x0) * w, (R.y1 - R.y0) * h);
  if (!lm) return;
  for (const p of lm) { g.beginPath(); g.arc(p.x * w, p.y * h, 4, 0, 7); g.fill(); }
  g.beginPath(); g.moveTo(lm[4].x * w, lm[4].y * h); g.lineTo(lm[8].x * w, lm[8].y * h); g.stroke();
}
async function start() {
  const msg = $('camMsg');
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, frameRate: { ideal: 30 } } });
    await video.play();
  } catch (e) {
    $('allow').hidden = e.name !== 'NotAllowedError';
    msg.textContent = e.name === 'NotAllowedError' ? 'Chrome needs your permission to use the camera.'
      : e.name === 'NotReadableError' ? 'Another app is using the camera. Close it, then reopen this panel.'
      : e.name === 'NotFoundError' ? 'No camera found.' : `Camera error: ${e.message}`;
    return;
  }
  $('allow').hidden = true; msg.textContent = 'Loading hand tracking…';
  let hands;
  try {
    const files = await FilesetResolver.forVisionTasks('/vendor/wasm');
    const make = delegate => HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: '/vendor/hand_landmarker.task', delegate }, runningMode: 'VIDEO', numHands: 1 });
    hands = await make('GPU').catch(() => make('CPU'));
  } catch (e) { console.error(e); msg.textContent = 'Hand tracking failed to load. Reopen this panel to retry.'; return; }
  let n = 0, since = performance.now(), fps = 0;
  const frame = () => {
    const t = performance.now(), lm = hands.detectForVideo(video, t).landmarks[0];
    onHand(lm, t, video.videoWidth / video.videoHeight); draw(lm);
    n++; if (t - since > 1000) { fps = Math.round(n * 1000 / (t - since)); n = 0; since = t; }
    msg.textContent = (paused ? 'Paused' : lm ? 'Hand found' : 'Show your hand to the camera') + (fps ? ` · ${fps} fps` : '');
    video.requestVideoFrameCallback(frame);
  };
  video.requestVideoFrameCallback(frame);
}

$('pause').onclick = () => { paused = !paused; $('pause').textContent = paused ? 'Resume' : 'Pause'; tracker.reset(); send(null); };
$('allow').onclick = () => chrome.tabs.create({ url: 'permission.html' }); // side panels can't show the camera prompt
chrome.runtime.onMessage.addListener(m => { if (m === 'camera-allowed') start(); });
$('size').oninput = () => { tracker.size = Number($('size').value); chrome.storage.local.set({ reach: tracker.size }); };
$('smoothing').oninput = () => { tracker.setSmoothing(Number($('smoothing').value)); chrome.storage.local.set({ smoothing: tracker.smoothing }); };
chrome.storage.local.get(['reach', 'smoothing']).then(({ reach, smoothing }) => {
  if (reach) $('size').value = tracker.size = reach;
  if (smoothing !== undefined) { tracker.setSmoothing(smoothing); $('smoothing').value = smoothing; }
});
globalThis.noHands = { onHand }; // lets tests feed in hand positions
link(); start();
