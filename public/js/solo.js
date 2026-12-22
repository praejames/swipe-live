/* ==========================================================================
   Swipe Live — Solo Practice Controller (Mac local mode, no hotspot needed)
   ========================================================================== */

(() => {
  let decks = [];
  let selectedDeckId = null;
  let timerMode = 'question';
  let duration = 20;
  let queue = [];
  let totalQuestions = 0;
  let completed = 0;
  let score = 0;
  let logs = [];
  let deadline = null;
  let timerHandle = null;
  let questionStartedAt = null;
  let active = false;
  let swiping = false;
  let muted = false;

  const stage = document.getElementById('soloStage');
  const elTimer = document.getElementById('soloTimer');
  const elStats = document.getElementById('soloStatsRow');
  const elProgress = document.getElementById('soloProgress');
  const elTitle = document.getElementById('soloTitle');
  const elScore = document.getElementById('soloScore');
  const elPad = document.getElementById('soloPad');
  const btnUp = document.getElementById('btnSoloUp');

  document.getElementById('btnSoloMute').onclick = () => {
    muted = !muted;
    window.swipeSFX.setMuted(muted);
    document.getElementById('btnSoloMute').textContent = muted ? 'Off' : 'SFX';
  };

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  async function init() {
    try {
      const settings = await (await fetch('/api/settings')).json();
      applyAppearance(settings);
      document.getElementById('soloBrand').textContent = `${settings.gameName || 'Swipe'} Solo`;
      decks = await (await fetch('/api/decks')).json();
      if (decks.length) selectedDeckId = decks[0].id;
    } catch (_) {
      decks = [];
    }
    renderSetup();
  }

  function renderSetup() {
    active = false;
    clearInterval(timerHandle);
    elTimer.classList.add('hidden');
    elStats.classList.add('hidden');
    elPad.classList.add('hidden');

    stage.innerHTML = `
      <div class="playing-card join-card">
        <div style="text-align:center">
          <div class="chip chip-accent" style="margin-bottom:0.4rem">Solo Practice</div>
          <h1>Choose a Deck</h1>
        </div>
        <div>
          <label class="field-label" for="selSoloDeck">Question Deck</label>
          <select class="select" id="selSoloDeck">
            ${decks.map((d) => `<option value="${d.id}" ${d.id === selectedDeckId ? 'selected' : ''}>${escapeHtml(d.title)} (${d.questions.length} Q)</option>`).join('')}
          </select>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.65rem">
          <div>
            <label class="field-label" for="selSoloTimer">Timer Type</label>
            <select class="select" id="selSoloTimer">
              <option value="question" ${timerMode === 'question' ? 'selected' : ''}>Per Question</option>
              <option value="session" ${timerMode === 'session' ? 'selected' : ''}>Whole Session</option>
            </select>
          </div>
          <div>
            <label class="field-label" for="inpSoloSec">Seconds</label>
            <input class="input tabular" type="number" id="inpSoloSec" min="5" max="1800" value="${duration}">
          </div>
        </div>
        <button class="btn btn-primary btn-lg" id="btnSoloStart" ${decks.length ? '' : 'disabled'}>Start Solo Round</button>
      </div>
    `;

    document.getElementById('selSoloDeck').onchange = (e) => { selectedDeckId = e.target.value; };
    document.getElementById('selSoloTimer').onchange = (e) => { timerMode = e.target.value; };
    document.getElementById('inpSoloSec').onchange = (e) => { duration = Math.max(5, Number(e.target.value) || 20); };
    document.getElementById('btnSoloStart').onclick = startSolo;
  }

  function startSolo() {
    const deck = decks.find((d) => d.id === selectedDeckId);
    if (!deck || !deck.questions.length) return;
    window.swipeSFX.unlock();
    window.swipeSFX.startGame();

    queue = deck.questions.map((q, i) => ({
      index: i + 1,
      text: q.text,
      answer: q.answer,
      rightPoints: q.rightPoints ?? 10,
      wrongPoints: q.wrongPoints ?? -5,
      trashPoints: q.trashPoints ?? 0,
      deferredOnce: false,
    }));
    totalQuestions = queue.length;
    completed = 0;
    score = 0;
    logs = [];
    active = true;
    elTitle.textContent = deck.title;
    elStats.classList.remove('hidden');
    elPad.classList.remove('hidden');
    elTimer.classList.remove('hidden');

    if (timerMode === 'session') {
      deadline = Date.now() + duration * 1000;
    } else {
      deadline = Date.now() + duration * 1000;
    }
    questionStartedAt = Date.now();
    clearInterval(timerHandle);
    timerHandle = setInterval(tick, 200);
    renderCard();
  }

  function tick() {
    if (!active || !deadline) return;
    const rem = Math.max(0, deadline - Date.now());
    elTimer.textContent = formatClock(rem);
    elTimer.classList.toggle('urgent', rem <= 5000 && rem > 0);
    if (rem <= 0) {
      if (timerMode === 'session') finishSolo();
      else submitDir('TIMEOUT', document.getElementById('soloCard'));
    }
  }

  function renderCard() {
    elProgress.textContent = `${completed}/${totalQuestions}`;
    elScore.textContent = `${score} pts`;
    if (!queue.length) {
      finishSolo();
      return;
    }
    const card = queue[0];
    btnUp.disabled = card.deferredOnce;
    questionStartedAt = Date.now();
    if (timerMode === 'question') deadline = Date.now() + duration * 1000;

    stage.innerHTML = `
      <div class="deck-stage">
        ${queue.length > 2 ? '<div class="deck-ghost g2"></div>' : ''}
        ${queue.length > 1 ? '<div class="deck-ghost g1"></div>' : ''}
        <article class="playing-card swipe-card" id="soloCard">
          <div class="swipe-stamp stamp-true" id="sTrue">TRUE</div>
          <div class="swipe-stamp stamp-false" id="sFalse">FALSE</div>
          <div class="swipe-stamp stamp-later" id="sLater">LATER</div>
          <div class="swipe-stamp stamp-trash" id="sTrash">TRASH</div>
          <div class="card-meta-top">
            <span>Card #${card.index}</span>
            <span>${queue.length} left</span>
          </div>
          <div class="card-question-body">
            <p class="card-question-text">${escapeHtml(card.text)}</p>
          </div>
          <div class="card-meta-bottom">
            ${card.deferredOnce ? '<span class="chip chip-later">Revisit · 50% pts</span>' : `<span>+${card.rightPoints} · ${card.wrongPoints}</span>`}
            <span>${card.deferredOnce ? 'No Pass Left' : '↑ Pass Once'}</span>
          </div>
        </article>
      </div>
    `;
    bindDrag(document.getElementById('soloCard'), card);
  }

  function submitDir(dir, el) {
    if (!active || swiping || !queue.length) return;
    const card = queue[0];
    if (dir === 'UP' && card.deferredOnce) {
      showToast('Pass once only!');
      return;
    }
    swiping = true;
    const timeSec = Number(((Date.now() - questionStartedAt) / 1000).toFixed(2));
    if (dir !== 'TIMEOUT') window.swipeSFX.whoosh();

    if (el && dir !== 'TIMEOUT') {
      el.style.transition = 'transform 0.24s ease, opacity 0.22s ease';
      const vec = { T: 'translate3d(135%, 20px, 0) rotate(20deg)', F: 'translate3d(-135%, 20px, 0) rotate(-20deg)', UP: 'translate3d(0, -135%, 0)', DOWN: 'translate3d(0, 135%, 0)' };
      el.style.transform = vec[dir];
      el.style.opacity = '0';
    }

    setTimeout(() => {
      swiping = false;
      if (dir === 'UP') {
        queue.shift();
        card.deferredOnce = true;
        queue.push(card);
        window.swipeSFX.later();
        logs.push({ q: card.text, key: card.answer, action: 'UP', outcome: 'PASSED', pts: 0, timeSec });
      } else {
        queue.shift();
        completed += 1;
        let pts = 0;
        let outcome = 'WRONG';
        if (dir === 'TIMEOUT') { outcome = 'TIMED_OUT'; pts = 0; window.swipeSFX.wrong(); }
        else if (dir === 'DOWN') { outcome = 'TRASHED'; pts = card.trashPoints; window.swipeSFX.trash(); }
        else if (dir === card.answer) {
          outcome = 'CORRECT';
          pts = Math.round(card.rightPoints * (card.deferredOnce ? 0.5 : 1));
          window.swipeSFX.correct();
        } else {
          outcome = 'WRONG';
          pts = card.wrongPoints > 0 ? -card.wrongPoints : card.wrongPoints;
          window.swipeSFX.wrong();
        }
        score += pts;
        logs.push({ q: card.text, key: card.answer, action: dir, outcome, pts, timeSec });
      }
      renderCard();
    }, dir === 'TIMEOUT' ? 10 : 180);
  }

  function finishSolo() {
    active = false;
    clearInterval(timerHandle);
    elTimer.classList.add('hidden');
    elPad.classList.add('hidden');
    window.swipeSFX.fanfare();
    window.launchConfetti(document.getElementById('confettiCanvas'));

    const c = logs.filter((l) => l.outcome === 'CORRECT').length;
    const w = logs.filter((l) => l.outcome === 'WRONG').length;
    const p = logs.filter((l) => l.outcome === 'PASSED').length;
    const t = logs.filter((l) => l.outcome === 'TRASHED').length;

    stage.innerHTML = `
      <div class="playing-card handoff-card">
        <div class="handoff-label">Solo Round Complete</div>
        <h2 class="handoff-name">${score} pts</h2>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;justify-content:center">
          <span class="chip chip-true">${c} Right</span>
          <span class="chip chip-false">${w} Wrong</span>
          <span class="chip chip-later">${p} Passed</span>
          <span class="chip">${t} Trashed</span>
        </div>
        <div class="row-wrap" style="justify-content:center;margin-top:0.8rem">
          <button class="btn" id="btnSoloCsv">Download CSV</button>
          <button class="btn btn-primary" id="btnSoloAgain">Play Again</button>
        </div>
      </div>
    `;
    document.getElementById('btnSoloAgain').onclick = renderSetup;
    document.getElementById('btnSoloCsv').onclick = () => {
      const csv = ['Question,Key,Action,Outcome,Points,TimeSec', ...logs.map((l) => `"${l.q.replace(/"/g, '""')}",${l.key},${l.action},${l.outcome},${l.pts},${l.timeSec}`)].join('\n');
      SwipeTemplates.triggerDownload(`swipe-solo-${Date.now()}.csv`, csv, 'text/csv');
    };
  }

  function bindDrag(el, card) {
    const sTrue = document.getElementById('sTrue');
    const sFalse = document.getElementById('sFalse');
    const sLater = document.getElementById('sLater');
    const sTrash = document.getElementById('sTrash');
    let drag = false; let sx = 0; let sy = 0; let dx = 0; let dy = 0;
    const clear = () => { sTrue.style.opacity = 0; sFalse.style.opacity = 0; sLater.style.opacity = 0; sTrash.style.opacity = 0; };
    el.addEventListener('pointerdown', (e) => { drag = true; sx = e.clientX; sy = e.clientY; el.setPointerCapture(e.pointerId); el.style.transition = 'none'; window.swipeSFX.unlock(); });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      dx = e.clientX - sx; dy = e.clientY - sy;
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${dx * 0.04}deg)`;
      clear();
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (dx > 18) sTrue.style.opacity = Math.min(1, dx / 78);
        else if (dx < -18) sFalse.style.opacity = Math.min(1, -dx / 78);
      } else {
        if (dy < -18 && !card.deferredOnce) sLater.style.opacity = Math.min(1, -dy / 78);
        else if (dy > 18) sTrash.style.opacity = Math.min(1, dy / 78);
      }
    });
    const end = () => {
      if (!drag) return;
      drag = false; clear();
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (dx > 78) return submitDir('T', el);
        if (dx < -78) return submitDir('F', el);
      } else {
        if (dy < -78) return submitDir('UP', el);
        if (dy > 78) return submitDir('DOWN', el);
      }
      el.style.transition = 'transform 0.3s cubic-bezier(0.22, 1.4, 0.36, 1)';
      el.style.transform = 'translate3d(0,0,0)';
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  document.querySelectorAll('#soloPad [data-dir]').forEach((b) => {
    b.onclick = () => submitDir(b.dataset.dir, document.getElementById('soloCard'));
  });
  window.addEventListener('keydown', (e) => {
    if (!active) return;
    if (e.key === 'ArrowRight') submitDir('T', document.getElementById('soloCard'));
    if (e.key === 'ArrowLeft') submitDir('F', document.getElementById('soloCard'));
    if (e.key === 'ArrowUp') submitDir('UP', document.getElementById('soloCard'));
    if (e.key === 'ArrowDown') submitDir('DOWN', document.getElementById('soloCard'));
  });

  init();
})();
