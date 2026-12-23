navigator.mediaDevices.getUserMedia({ video: true }).then(s => {
  s.getTracks().forEach(t => t.stop());
  document.getElementById('msg').textContent = 'All set. Go back to your chess.com tab.';
  chrome.runtime.sendMessage('camera-allowed').catch(() => {});
}).catch(e => {
  document.getElementById('msg').textContent = `Camera not allowed (${e.name}). Click the icon left of the address bar, allow the camera, then refresh this page.`;
});
