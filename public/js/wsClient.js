/* ==========================================================================
   Swipe Live — Auto-reconnecting WebSocket Client
   Resilient on phone hotspots (Pixel 8 Pro / offline Wi-Fi)
   ========================================================================== */

class SwipeSocket {
  constructor(role, { onMessage, onStatus, getReconnectId } = {}) {
    this.role = role;
    this.onMessage = onMessage || (() => {});
    this.onStatus = onStatus || (() => {});
    this.getReconnectId = getReconnectId || (() => null);
    this.ws = null;
    this.retryTimer = null;
    this.connect();
  }

  connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws`;
    this.onStatus('connecting');
    try {
      this.ws = new WebSocket(url);
    } catch (_) {
      this.scheduleRetry();
      return;
    }

    this.ws.addEventListener('open', () => {
      this.onStatus('connected');
      this.send({
        type: 'REGISTER',
        role: this.role,
        participantId: this.getReconnectId(),
      });
    });

    this.ws.addEventListener('message', (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        this.onMessage(msg);
      } catch (_) {
        // ignore malformed packets
      }
    });

    this.ws.addEventListener('close', () => {
      this.onStatus('offline');
      this.scheduleRetry();
    });

    this.ws.addEventListener('error', () => {
      this.onStatus('offline');
    });
  }

  scheduleRetry() {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, 1200);
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }
}

function applyAppearance(settings = {}) {
  const theme = settings.theme === 'dark' ? 'dark' : 'light';
  const accent = settings.accent || 'terracotta';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-accent', accent);
  if (window.swipeSFX && typeof settings.soundMuted === 'boolean') {
    window.swipeSFX.setMuted(settings.soundMuted);
  }
}

function formatClock(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function showToast(text) {
  let host = document.getElementById('toastContainer');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toastContainer';
    host.className = 'toast-container';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

window.SwipeSocket = SwipeSocket;
window.applyAppearance = applyAppearance;
window.formatClock = formatClock;
window.showToast = showToast;
