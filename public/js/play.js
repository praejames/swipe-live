/* ==========================================================================
   Swipe Live — Mobile / iPad Player Swipe Controller
   Supports: Join, Group Claim, Pass-Device Handoff ("I'm Ready"), 4-Dir Swipe
   ========================================================================== */

(() => {
  const SESSION_KEY = 'swipe_live_participant_id';
  let participantId = sessionStorage.getItem(SESSION_KEY) || null;
  let state = null;
  let selectedGroupId = null;
  let chosenStudent = null;
  let renderedCardKey = null;
  let localMuted = false;
  let lastTickSec = null;
  let swipingLock = false;

  const stage = document.getElementById('playStage');
  const elDot = document.getElementById('playerDot');
  const elLabel = document.getElementById('playerLabel');
  const elTimer = document.getElementById('playTimer');
  const elStatsRow = document.getElementById('playStatsRow');
  const elProgress = document.getElementById('playProgress');
  const elTurn = document.getElementById('playStudentTurn');
  const elScore = document.getElementById('playScore');
  const elPad = document.getElementById('directionPad');
  const btnDirUp = document.getElementById('btnDirUp');
  const btnMute = document.getElementById('btnPlayMute');

  btnMute.onclick = () => {
    localMuted = !localMuted;
    window.swipeSFX.setMuted(localMuted);
    btnMute.textContent = localMuted ? 'Off' : 'SFX';
  };

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  const sock = new SwipeSocket('player', {
    getReconnectId: () => participantId,
    onMessage(msg) {
      if (msg.type === 'JOINED') {
        participantId = msg.participantId;
        sessionStorage.setItem(SESSION_KEY, participantId);
        window.swipeSFX.flipReady();
        return;
      }
      if (msg.type === 'KICKED') {
        participantId = null;
        sessionStorage.removeItem(SESSION_KEY);
        showToast('Removed from room by host.');
        renderedCardKey = null;
        render();
        return;
      }
      if (msg.type === 'ERROR') {
        showToast(msg.error || 'Unable to perform action.');
        return;
      }
      if (msg.type === 'SWIPE_ACK') {
        swipingLock = false;
        const p = msg.payload;
        if (p && p.ok) {
          showFeedback(p.outcome, p.points);
          if (p.outcome === 'CORRECT') window.swipeSFX.correct();
          else if (p.outcome === 'WRONG') window.swipeSFX.wrong();
          else if (p.outcome === 'PASSED') window.swipeSFX.later();
          else if (p.outcome === 'TRASHED') window.swipeSFX.trash();
        }
        return;
      }
      if (msg.type === 'STATE') {
        const wasWaiting = state?.participant?.waitingForReady;
        state = msg.payload;
        applyAppearance(state.settings);
        if (localMuted) window.swipeSFX.setMuted(true);

        if (state.participant && state.participant.waitingForReady && !wasWaiting && state.status === 'playing') {
          window.swipeSFX.handoff();
          chosenStudent = state.participant.currentStudentName;
        }
        render();
      }
    },
  });

  function showFeedback(outcome, pts) {
    const map = {
      CORRECT: { text: `+${pts} Right!`, bg: 'var(--tone-true)' },
      WRONG: { text: `${pts} Wrong`, bg: 'var(--tone-false)' },
      PASSED: { text: `Saved for End`, bg: 'var(--tone-later)' },
      TRASHED: { text: `${pts ? pts + ' ' : ''}Trashed`, bg: 'var(--tone-trash)' },
      TIMED_OUT: { text: `Time Up (0)`, bg: 'var(--tone-false)' },
    };
    const info = map[outcome];
    if (!info) return;
    const el = document.createElement('div');
    el.className = 'feedback-flash';
    el.style.background = info.bg;
    el.textContent = info.text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 560);
  }

  function updateClock() {
    if (!state || state.status !== 'playing' || !state.participant) {
      elTimer.classList.add('hidden');
      lastTickSec = null;
      return;
    }
    if (state.participant.waitingForReady || state.participant.finished) {
      elTimer.classList.add('hidden');
      return;
    }
    const deadline = state.config.timerMode === 'session'
      ? state.sessionDeadline
      : state.participant.questionDeadline;
    if (!deadline) {
      elTimer.classList.add('hidden');
      return;
    }
    const rem = Math.max(0, deadline - Date.now());
    const sec = Math.ceil(rem / 1000);
    elTimer.textContent = formatClock(rem);
    elTimer.classList.remove('hidden');
    elTimer.classList.toggle('urgent', sec <= 5 && sec > 0);
    if (sec <= 5 && sec > 0 && sec !== lastTickSec) {
      lastTickSec = sec;
      window.swipeSFX.tick(true);
    }
  }
  setInterval(updateClock, 200);

  function render() {
    if (!state) return;
    const p = state.participant;
    elLabel.textContent = p ? p.name : (state.settings?.gameName || 'Swipe');
    elDot.style.background = p ? p.color : 'var(--accent)';

    // Not joined yet
    if (!p) {
      elStatsRow.classList.add('hidden');
      elPad.classList.add('hidden');
      renderedCardKey = null;
      renderJoinScreen();
      return;
    }

    elStatsRow.classList.remove('hidden');
    elProgress.textContent = `${p.completedCount}/${state.totalQuestions} done`;
    elTurn.textContent = (state.config.mode === 'group' || state.config.mode === 'everybody')
      ? p.currentStudentName
      : '';
    elScore.textContent = state.projectorMode === 'mystery' ? 'Score Hidden' : `${p.score} pts`;

    // Lobby waiting
    if (state.status === 'lobby') {
      elPad.classList.add('hidden');
      renderedCardKey = null;
      stage.innerHTML = `
        <div class="playing-card handoff-card">
          <div class="handoff-label">Connected</div>
          <h2 class="handoff-name">${escapeHtml(p.name)}</h2>
          <p style="color:var(--ink-secondary);margin:0;line-height:1.45">
            Look up at the projector screen for your group seating. The teacher will start shortly.
          </p>
          <div class="waiting-dots" style="margin-top:0.6rem"><i></i><i></i><i></i></div>
        </div>
      `;
      return;
    }

    // Paused
    if (state.status === 'paused') {
      elPad.classList.add('hidden');
      renderedCardKey = null;
      stage.innerHTML = `
        <div class="playing-card handoff-card">
          <div class="handoff-label">Paused</div>
          <h2 class="handoff-name">Eyes on Teacher</h2>
          <p style="color:var(--ink-secondary);margin:0">The game will resume in a moment.</p>
        </div>
      `;
      return;
    }

    // Finished / Revealed
    if (state.status === 'finished' || state.status === 'revealed') {
      elPad.classList.add('hidden');
      renderedCardKey = null;
      stage.innerHTML = `
        <div class="playing-card handoff-card">
          <div class="handoff-label">${state.status === 'revealed' ? 'Final Results' : 'Round Complete'}</div>
          <h2 class="handoff-name">${state.projectorMode === 'mystery' ? 'All Done!' : `${p.score} pts`}</h2>
          ${state.rank ? `<div class="chip chip-accent" style="font-size:0.95rem">Rank #${state.rank}</div>` : ''}
          <div style="display:flex;gap:0.6rem;flex-wrap:wrap;justify-content:center;margin-top:0.5rem">
            <span class="chip chip-true">${p.stats.correct} Right</span>
            <span class="chip chip-false">${p.stats.wrong} Wrong</span>
            <span class="chip chip-later">${p.stats.passed} Passed</span>
            <span class="chip">${p.stats.trashed} Trashed</span>
          </div>
          <p style="color:var(--ink-secondary);font-size:0.9rem;margin:0.5rem 0 0">Watch the big screen for the dramatic race-list reveal!</p>
        </div>
      `;
      return;
    }

    // Pass-the-device handoff ("Pass to [Student Name]" + "I'm Ready to Start")
    if (p.waitingForReady) {
      elPad.classList.add('hidden');
      renderedCardKey = null;
      renderHandoff(p);
      return;
    }

    // Waiting for next question (Parallel mode or finished early)
    if (!p.currentCard) {
      elPad.classList.add('hidden');
      renderedCardKey = null;
      stage.innerHTML = `
        <div class="playing-card handoff-card">
          <div class="handoff-label">${p.finished ? 'Deck Finished' : 'Answer Locked'}</div>
          <h2 class="handoff-name">${p.finished ? 'Great Job!' : 'Waiting…'}</h2>
          <p style="color:var(--ink-secondary);margin:0">
            ${p.finished ? 'Watch the projector as everyone wraps up!' : 'Next question coming right up from your teacher.'}
          </p>
          <div class="waiting-dots" style="margin-top:0.4rem"><i></i><i></i><i></i></div>
        </div>
      `;
      return;
    }

    // Active Swipe Card Deck!
    elPad.classList.remove('hidden');
    btnDirUp.disabled = !p.currentCard.canPass;
    const cardKey = `${p.currentCard.index}-${p.currentCard.deferredOnce ? 'R' : '1'}-${p.completedCount}`;
    if (renderedCardKey !== cardKey) {
      renderedCardKey = cardKey;
      renderCardDeck(p.currentCard, p.remainingCount);
    }
  }

  function renderJoinScreen() {
    const mode = state.config.mode;
    if (mode === 'group') {
      const groups = state.availableGroups || [];
      stage.innerHTML = `
        <div class="playing-card join-card">
          <div style="text-align:center">
            <div class="chip chip-accent" style="margin-bottom:0.4rem">Group Mode</div>
            <h1>Pick Your Group</h1>
          </div>
          <div class="group-pick-grid">
            ${groups.map((g) => `
              <button class="group-pick-btn ${selectedGroupId === g.id ? 'selected' : ''}" data-gid="${g.id}" style="--team-color:${g.color}">
                <div style="display:flex;align-items:center;gap:0.4rem">
                  <span class="color-dot" style="background:${g.color}"></span>
                  <strong style="font-size:0.95rem">${escapeHtml(g.name)}</strong>
                </div>
                <span style="font-size:0.75rem;color:var(--ink-secondary)">${g.members.length} students${g.connected ? ' · active' : ''}</span>
              </button>
            `).join('')}
          </div>
          <button class="btn btn-primary btn-lg" id="btnJoinGroup" ${selectedGroupId ? '' : 'disabled'}>Join as Group</button>
        </div>
      `;
      stage.querySelectorAll('[data-gid]').forEach((btn) => {
        btn.onclick = () => {
          selectedGroupId = btn.dataset.gid;
          window.swipeSFX.unlock();
          renderJoinScreen();
        };
      });
      document.getElementById('btnJoinGroup').onclick = () => {
        window.swipeSFX.unlock();
        sock.send({ type: 'JOIN', groupId: selectedGroupId });
      };
      return;
    }

    if (mode === 'everybody') {
      stage.innerHTML = `
        <div class="playing-card join-card" style="text-align:center">
          <div class="chip chip-accent" style="align-self:center">Everybody Mode</div>
          <h1>Shared Class Device</h1>
          <p style="color:var(--ink-secondary);margin:0;line-height:1.45">
            Tap below to connect this iPad or phone for pass-around play.
          </p>
          <button class="btn btn-primary btn-lg" id="btnJoinClass">Connect Class Device</button>
        </div>
      `;
      document.getElementById('btnJoinClass').onclick = () => {
        window.swipeSFX.unlock();
        sock.send({ type: 'JOIN', name: 'Class Device' });
      };
      return;
    }

    // Fast or Parallel Mode
    stage.innerHTML = `
      <div class="playing-card join-card">
        <div style="text-align:center">
          <div class="chip chip-accent" style="margin-bottom:0.4rem">${mode === 'parallel' ? 'Parallel Mode' : 'Fast Mode'}</div>
          <h1>${escapeHtml(state.settings?.gameName || 'Swipe')}</h1>
        </div>
        <div>
          <label class="field-label" for="inpPlayerName">Your Name</label>
          <input class="input" id="inpPlayerName" maxlength="32" placeholder="Enter your name…" autocomplete="off" ${state.roomLocked ? 'disabled' : ''}>
        </div>
        ${state.roomLocked ? `<p style="color:var(--tone-false);font-weight:700;text-align:center;margin:0">Room is currently locked by the teacher.</p>` : ''}
        <button class="btn btn-primary btn-lg" id="btnJoinSolo" ${state.roomLocked ? 'disabled' : ''}>Join Game</button>
      </div>
    `;
    const inp = document.getElementById('inpPlayerName');
    const submit = () => {
      window.swipeSFX.unlock();
      const val = inp.value.trim();
      if (!val) { showToast('Please type your name first.'); return; }
      sock.send({ type: 'JOIN', name: val });
    };
    document.getElementById('btnJoinSolo').onclick = submit;
    inp.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  }

  function renderHandoff(p) {
    const isAny = state.config.turnOrder === 'any' && p.members.length > 1;
    const activePick = chosenStudent || p.currentStudentName;

    const pickerHtml = isAny ? `
      <div style="width:100%">
        <div class="field-label" style="margin-bottom:0.4rem">Choose who plays next</div>
        <div class="student-pick-pills">
          ${p.members.map((m) => {
            const played = (p.playedMembers || []).includes(m);
            return `<button class="student-pill ${activePick === m ? 'selected' : ''} ${played ? 'played' : ''}" data-student="${escapeHtml(m)}">${escapeHtml(m)}</button>`;
          }).join('')}
        </div>
      </div>
    ` : '';

    stage.innerHTML = `
      <div class="playing-card handoff-card">
        <div class="handoff-label">Pass Device To</div>
        <h2 class="handoff-name">${escapeHtml(activePick)}</h2>
        ${pickerHtml}
        <p style="color:var(--ink-secondary);margin:0;font-size:0.9rem">
          Get ready for ${state.config.questionsPerTurn} ${state.config.questionsPerTurn === 1 ? 'card' : 'cards'}!
        </p>
        <button class="btn btn-primary btn-lg" id="btnImReady" style="margin-top:0.5rem;width:100%;max-width:280px">
          I'm Ready to Start
        </button>
      </div>
    `;

    stage.querySelectorAll('[data-student]').forEach((btn) => {
      btn.onclick = () => {
        chosenStudent = btn.dataset.student;
        renderHandoff(p);
      };
    });

    document.getElementById('btnImReady').onclick = () => {
      window.swipeSFX.unlock();
      window.swipeSFX.flipReady();
      sock.send({ type: 'READY', studentName: activePick });
      chosenStudent = null;
    };
  }

  function renderCardDeck(card, remaining) {
    const revisitBadge = card.deferredOnce
      ? `<span class="chip chip-later">Revisit · ${state.config.revisitPercent}% pts</span>`
      : `<span>+${card.rightPoints} right · ${card.wrongPoints} wrong</span>`;

    stage.innerHTML = `
      <div class="deck-stage">
        ${remaining > 2 ? '<div class="deck-ghost g2"></div>' : ''}
        ${remaining > 1 ? '<div class="deck-ghost g1"></div>' : ''}
        <article class="playing-card swipe-card" id="activeCard">
          <div class="swipe-stamp stamp-true" id="stampTrue">TRUE</div>
          <div class="swipe-stamp stamp-false" id="stampFalse">FALSE</div>
          <div class="swipe-stamp stamp-later" id="stampLater">LATER</div>
          <div class="swipe-stamp stamp-trash" id="stampTrash">TRASH</div>

          <div class="card-meta-top">
            <span>Card #${card.index}</span>
            <span>${remaining} left</span>
          </div>
          <div class="card-question-body">
            <p class="card-question-text">${escapeHtml(card.text)}</p>
          </div>
          <div class="card-meta-bottom">
            ${revisitBadge}
            <span>${card.canPass ? '↑ Pass Once' : 'No Pass Left'}</span>
          </div>
        </article>
      </div>
    `;

    bindSwipePhysics(document.getElementById('activeCard'), card);
  }

  function commitSwipe(dir, cardEl = null) {
    if (swipingLock || !state?.participant?.currentCard) return;
    if (dir === 'UP' && !state.participant.currentCard.canPass) {
      showToast('This card can only be passed once!');
      if (cardEl) cardEl.style.transform = 'translate3d(0,0,0)';
      return;
    }
    swipingLock = true;
    window.swipeSFX.unlock();
    window.swipeSFX.whoosh();

    if (cardEl) {
      cardEl.style.transition = 'transform 0.28s cubic-bezier(0.2, 0.8, 0.3, 1), opacity 0.25s ease';
      const vectors = {
        T: 'translate3d(135%, 20px, 0) rotate(22deg)',
        F: 'translate3d(-135%, 20px, 0) rotate(-22deg)',
        UP: 'translate3d(0, -135%, 0) scale(0.85)',
        DOWN: 'translate3d(0, 135%, 0) rotate(8deg) scale(0.8)',
      };
      cardEl.style.transform = vectors[dir] || vectors.T;
      cardEl.style.opacity = '0';
    }

    setTimeout(() => {
      sock.send({ type: 'SWIPE', direction: dir });
    }, 180);
  }

  function bindSwipePhysics(el, card) {
    if (!el) return;
    const stampTrue = document.getElementById('stampTrue');
    const stampFalse = document.getElementById('stampFalse');
    const stampLater = document.getElementById('stampLater');
    const stampTrash = document.getElementById('stampTrash');

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dy = 0;
    const threshold = 78;

    const resetStamps = () => {
      stampTrue.style.opacity = 0;
      stampFalse.style.opacity = 0;
      stampLater.style.opacity = 0;
      stampTrash.style.opacity = 0;
    };

    const onDown = (e) => {
      if (swipingLock) return;
      dragging = true;
      window.swipeSFX.unlock();
      startX = e.clientX;
      startY = e.clientY;
      dx = 0;
      dy = 0;
      el.setPointerCapture(e.pointerId);
      el.style.transition = 'none';
    };

    const onMove = (e) => {
      if (!dragging) return;
      dx = e.clientX - startX;
      dy = e.clientY - startY;
      const rot = dx * 0.045;
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${rot}deg)`;

      resetStamps();
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (dx > 18) stampTrue.style.opacity = Math.min(1, dx / threshold);
        else if (dx < -18) stampFalse.style.opacity = Math.min(1, -dx / threshold);
      } else {
        if (dy < -18 && card.canPass) stampLater.style.opacity = Math.min(1, -dy / threshold);
        else if (dy > 18) stampTrash.style.opacity = Math.min(1, dy / threshold);
      }
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      resetStamps();

      if (Math.abs(dx) >= Math.abs(dy)) {
        if (dx > threshold) return commitSwipe('T', el);
        if (dx < -threshold) return commitSwipe('F', el);
      } else {
        if (dy < -threshold) return commitSwipe('UP', el);
        if (dy > threshold) return commitSwipe('DOWN', el);
      }

      el.style.transition = 'transform 0.35s cubic-bezier(0.22, 1.4, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0) rotate(0deg)';
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  }

  // Accessible Tap Direction Pad & Keyboard Arrows
  document.querySelectorAll('[data-dir]').forEach((btn) => {
    btn.onclick = () => {
      commitSwipe(btn.dataset.dir, document.getElementById('activeCard'));
    };
  });

  window.addEventListener('keydown', (e) => {
    if (!state?.participant?.currentCard || state.participant.waitingForReady) return;
    if (e.key === 'ArrowRight') commitSwipe('T', document.getElementById('activeCard'));
    if (e.key === 'ArrowLeft') commitSwipe('F', document.getElementById('activeCard'));
    if (e.key === 'ArrowUp') commitSwipe('UP', document.getElementById('activeCard'));
    if (e.key === 'ArrowDown') commitSwipe('DOWN', document.getElementById('activeCard'));
  });
})();
