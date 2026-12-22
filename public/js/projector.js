/* ==========================================================================
   Swipe Live — Projector / TV View Controller
   Supports: QR Lobby, Group Lineup, Live Bars/Question, Mystery, Race-List FLIP Reveal
   ========================================================================== */

(() => {
  let state = null;
  let networkInfo = { primaryUrl: '', qrDataUrl: '' };
  let lastRevealToken = 0;
  let revealAnimating = false;
  let lastTickSec = null;
  let localMuted = false;

  const stage = document.getElementById('projStage');
  const elName = document.getElementById('projGameName');
  const elModeBadge = document.getElementById('projModeBadge');
  const elDeckTitle = document.getElementById('projDeckTitle');
  const elTimer = document.getElementById('projTimer');
  const elFooterRight = document.getElementById('projFooterRight');
  const btnMute = document.getElementById('btnProjMute');

  btnMute.onclick = () => {
    localMuted = !localMuted;
    window.swipeSFX.setMuted(localMuted);
    btnMute.textContent = localMuted ? 'Muted' : 'SFX On';
  };

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function modeLabel(m) {
    return ({
      everybody: 'Everybody Mode',
      group: 'Group Mode',
      fast: 'Fast Mode',
      parallel: 'Parallel Mode',
    })[m] || m;
  }

  async function fetchNetwork() {
    try {
      const res = await fetch('/api/network');
      networkInfo = await res.json();
      if (state && state.projectorMode === 'lobby') render();
    } catch (_) {
      // retry silently
    }
  }

  fetchNetwork();
  setInterval(fetchNetwork, 10000);

  new SwipeSocket('projector', {
    onMessage(msg) {
      if (msg.type === 'PLAY_SFX') {
        window.swipeSFX.playByName(msg.sfx);
        return;
      }
      if (msg.type === 'STATE') {
        const prevEventSeq = state?.lastEvent?.seq;
        state = msg.payload;
        applyAppearance(state.settings);
        if (!localMuted && state.settings) {
          window.swipeSFX.setMuted(Boolean(state.settings.soundMuted));
          btnMute.textContent = state.settings.soundMuted ? 'Muted' : 'SFX On';
        }

        // Trigger sound feedback on live events
        if (state.lastEvent && state.lastEvent.seq !== prevEventSeq) {
          if (state.lastEvent.type === 'GAME_STARTED') window.swipeSFX.startGame();
          if (state.lastEvent.type === 'SWIPE') {
            if (state.lastEvent.outcome === 'CORRECT') window.swipeSFX.correct();
            else if (state.lastEvent.outcome === 'WRONG') window.swipeSFX.wrong();
            else if (state.lastEvent.outcome === 'PASSED') window.swipeSFX.later();
            else if (state.lastEvent.outcome === 'TRASHED') window.swipeSFX.trash();
          }
          if (state.lastEvent.type === 'PARALLEL_NEXT') window.swipeSFX.flipReady();
        }

        if (state.projectorMode === 'reveal' && state.autoDownloadToken !== lastRevealToken) {
          lastRevealToken = state.autoDownloadToken;
          renderRaceRevealAnimated();
          return;
        }
        if (!revealAnimating) render();
      }
    },
  });

  function updateClock() {
    if (!state || state.status !== 'playing') {
      elTimer.classList.add('hidden');
      lastTickSec = null;
      return;
    }
    const deadline = state.config.mode === 'parallel' && state.config.timerMode === 'question'
      ? state.parallelDeadline
      : state.config.timerMode === 'session'
        ? state.sessionDeadline
        : null;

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
    elName.textContent = state.settings?.gameName || 'Swipe';
    elModeBadge.textContent = modeLabel(state.config.mode);
    elDeckTitle.textContent = `${state.deckTitle} · ${state.totalQuestions} Q`;

    const connectedCount = state.standings.filter((s) => s.connected).length;
    elFooterRight.textContent = state.roomLocked
      ? `Room Locked · ${connectedCount} connected`
      : `${connectedCount} connected`;

    const pm = state.projectorMode;
    if (pm === 'lobby') renderLobby();
    else if (pm === 'lineup') renderLineup();
    else if (pm === 'mystery') renderMystery();
    else if (pm === 'reveal') renderRaceRevealStatic();
    else renderLive();
  }

  function renderLobby() {
    const joined = state.standings.filter((s) => s.connected);
    const url = networkInfo.primaryUrl || `${location.origin}/play.html`;
    const qrHtml = networkInfo.qrDataUrl
      ? `<img src="${networkInfo.qrDataUrl}" alt="Join QR Code">`
      : `<div style="width:260px;height:260px;display:flex;align-items:center;justify-content:center;color:#555;font-weight:700">Scan Unavailable</div>`;

    const pills = joined.length
      ? joined.map((p) => `
          <div class="proj-pill">
            <span class="color-dot" style="background:${p.color}"></span>
            <span>${escapeHtml(p.name)}</span>
          </div>
        `).join('')
      : `<span style="color:var(--ink-secondary);font-size:1.1rem;font-weight:600">Waiting for devices to join on your hotspot…</span>`;

    stage.innerHTML = `
      <div class="proj-lobby">
        <div class="proj-qr-card">
          ${qrHtml}
          <div style="margin-top:0.65rem;color:#333;font-size:0.85rem;font-weight:700;letter-spacing:0.06em;text-transform:uppercase">Scan to Join</div>
        </div>
        <div>
          <h1 class="proj-join-heading">Connect to the Wi-Fi hotspot & open:</h1>
          <div class="proj-join-url">${escapeHtml(url)}</div>
          <div style="margin-bottom:0.65rem;font-size:0.9rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--ink-secondary)">
            Ready to Play (${joined.length})
          </div>
          <div class="proj-joined-pills">${pills}</div>
        </div>
      </div>
    `;
  }

  function renderLineup() {
    const groups = state.groups || [];
    if (!groups.length) {
      stage.innerHTML = `<div class="playing-card proj-mystery"><h2>Ready to Begin!</h2><p style="color:var(--ink-secondary);font-size:1.2rem">No preset groups configured yet.</p></div>`;
      return;
    }
    stage.innerHTML = `
      <div class="proj-lineup">
        <h2 class="lineup-heading">Find Your Group & Sit Together</h2>
        <div class="lineup-grid">
          ${groups.map((g) => `
            <div class="lineup-card" style="--team-color:${g.color}">
              <h3>${escapeHtml(g.name)}</h3>
              <div class="lineup-members">
                ${(g.members || []).map((m) => `<span class="lineup-member">${escapeHtml(m)}</span>`).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  function renderMystery() {
    stage.innerHTML = `
      <div class="playing-card proj-mystery">
        <div class="chip chip-accent" style="margin-bottom:0.9rem">Scores Hidden</div>
        <h2>Final Standings Locked!</h2>
        <p style="color:var(--ink-secondary);font-size:1.25rem;line-height:1.5;margin:0.8rem 0 0">
          Keep swiping—every card counts. Watch the dramatic reveal when the round ends!
        </p>
      </div>
    `;
  }

  function renderBarsMarkup(list) {
    if (!list.length) {
      return `<div style="color:var(--ink-secondary);font-size:1.25rem;font-weight:600">Waiting for participants…</div>`;
    }
    const maxAbs = Math.max(20, ...list.map((s) => Math.max(0, s.score)));
    const minScore = Math.min(0, ...list.map((s) => s.score));
    const span = Math.max(20, maxAbs - minScore);

    return `
      <div class="bars-stage">
        ${list.map((s) => {
          const pct = Math.max(6, Math.round(((s.score - minScore) / span) * 100));
          const sub = state.config.mode === 'group' && s.currentStudentName
            ? escapeHtml(s.currentStudentName)
            : `${s.completedCount}/${s.totalQuestions}`;
          return `
            <div class="bar-col">
              <div class="bar-score tabular">${s.score}</div>
              <div class="bar-track">
                <div class="bar-fill" style="height:${pct}%; --team-color:${s.color}"></div>
              </div>
              <div class="bar-name">${escapeHtml(s.name)}</div>
              <div class="bar-student">${sub}</div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderLive() {
    const pq = state.currentProjectedQuestion;
    const list = state.standings;

    if (pq) {
      const answerHtml = pq.answer
        ? `<div class="proj-answer-stamp" style="color:${pq.answer === 'T' ? 'var(--tone-true)' : 'var(--tone-false)'}">
             ${pq.answer === 'T' ? 'TRUE' : 'FALSE'}
           </div>`
        : `<div class="proj-q-eyebrow" style="opacity:0.65">${pq.student ? `Now answering: ${escapeHtml(pq.student)}` : 'Swipe Right for True · Left for False'}</div>`;

      const showSideBars = state.config.mode === 'parallel' && list.length > 0;
      const sideBarsHtml = showSideBars ? `
        <div class="deck-panel" style="padding:1.1rem;height:100%;max-height:58vh;overflow:hidden;display:flex;flex-direction:column;gap:0.6rem">
          <div class="field-label" style="margin:0">Live Standings</div>
          <div class="stack-sm" style="overflow-y:auto">
            ${list.slice(0, 10).map((s, idx) => `
              <div style="display:flex;align-items:center;gap:0.6rem;padding:0.45rem 0.65rem;border-radius:10px;background:var(--surface-card)">
                <strong class="tabular" style="width:22px;color:var(--ink-secondary)">${idx + 1}</strong>
                <span class="color-dot" style="background:${s.color}"></span>
                <span style="flex:1;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(s.name)}</span>
                <strong class="tabular">${s.score}</strong>
              </div>
            `).join('')}
          </div>
        </div>
      ` : '';

      stage.innerHTML = `
        <div class="proj-question-layout ${showSideBars ? 'with-bars' : ''}">
          <div class="proj-card-wrap">
            <div class="playing-card proj-q-card">
              <div class="proj-q-eyebrow">Question ${pq.index} of ${state.totalQuestions}</div>
              <div class="proj-q-text">${escapeHtml(pq.text)}</div>
              ${answerHtml}
            </div>
          </div>
          ${sideBarsHtml}
        </div>
      `;
      return;
    }

    // Group Mode or Fast Mode: vibrant growing/shrinking color bars!
    stage.innerHTML = renderBarsMarkup(list);
  }

  function renderRaceRows(list, maxScore, revealRank = false) {
    return list.map((s, idx) => {
      const pct = maxScore > 0 ? Math.max(4, Math.round((Math.max(0, s.score) / maxScore) * 100)) : 4;
      const rankClass = revealRank ? (idx === 0 ? 'rank-1' : idx === 1 ? 'rank-2' : idx === 2 ? 'rank-3' : '') : '';
      return `
        <div class="race-row ${rankClass}" data-id="${s.id}">
          <div class="race-rank tabular">${idx + 1}</div>
          <div class="race-name-wrap">
            <div class="race-name" style="color:var(--ink-primary)">${escapeHtml(s.name)}</div>
            <div class="race-sub">${s.stats.correct} right · ${s.stats.wrong} wrong · ${s.accuracy}%</div>
          </div>
          <div class="race-bar-track">
            <div class="race-bar-fill" style="width:${revealRank ? pct : 12}%; --team-color:${s.color}"></div>
          </div>
          <div class="race-score tabular">${revealRank ? s.score : '—'}</div>
        </div>
      `;
    }).join('');
  }

  function renderRaceRevealStatic() {
    const finalList = state.standings;
    const maxScore = Math.max(10, ...finalList.map((s) => s.score));
    stage.innerHTML = `
      <div class="race-container">
        <h2 class="race-title">Final Race Results</h2>
        <div class="race-list" id="raceList">
          ${renderRaceRows(finalList, maxScore, true)}
        </div>
      </div>
    `;
  }

  function renderRaceRevealAnimated() {
    revealAnimating = true;
    const finalList = [...state.standings];
    const maxScore = Math.max(10, ...finalList.map((s) => s.score));
    // Start in reverse order so winners dramatically race to the top!
    const scrambled = [...finalList].reverse();

    stage.innerHTML = `
      <div class="race-container">
        <h2 class="race-title" id="raceHeading">Calculating Final Race…</h2>
        <div class="race-list" id="raceList">
          ${renderRaceRows(scrambled, maxScore, false)}
        </div>
      </div>
    `;

    window.swipeSFX.drumroll(1450);

    const raceListEl = document.getElementById('raceList');
    const headingEl = document.getElementById('raceHeading');

    // Step 1: Grow bars & reveal scores
    setTimeout(() => {
      if (!raceListEl) return;
      scrambled.forEach((s) => {
        const row = raceListEl.querySelector(`[data-id="${s.id}"]`);
        if (!row) return;
        const pct = maxScore > 0 ? Math.max(4, Math.round((Math.max(0, s.score) / maxScore) * 100)) : 4;
        row.querySelector('.race-bar-fill').style.width = `${pct}%`;
        row.querySelector('.race-score').textContent = s.score;
      });
      headingEl.textContent = 'Here They Come!';
    }, 600);

    // Step 2: FLIP animate rows smoothly into final ranked order!
    setTimeout(() => {
      if (!raceListEl) return;
      const firstRects = {};
      Array.from(raceListEl.children).forEach((el) => {
        firstRects[el.dataset.id] = el.getBoundingClientRect().top;
      });

      finalList.forEach((s, idx) => {
        const el = raceListEl.querySelector(`[data-id="${s.id}"]`);
        if (!el) return;
        el.querySelector('.race-rank').textContent = idx + 1;
        el.classList.remove('rank-1', 'rank-2', 'rank-3');
        if (idx === 0) el.classList.add('rank-1');
        else if (idx === 1) el.classList.add('rank-2');
        else if (idx === 2) el.classList.add('rank-3');
        raceListEl.appendChild(el);
      });

      Array.from(raceListEl.children).forEach((el) => {
        const prevTop = firstRects[el.dataset.id];
        const newTop = el.getBoundingClientRect().top;
        const dy = prevTop - newTop;
        el.style.transition = 'none';
        el.style.transform = `translateY(${dy}px)`;
      });

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          Array.from(raceListEl.children).forEach((el, idx) => {
            el.style.transition = `transform 0.85s cubic-bezier(0.22, 1.2, 0.36, 1) ${idx * 45}ms`;
            el.style.transform = idx === 0 ? 'scale(1.03)' : 'translateY(0)';
          });
        });
      });

      window.swipeSFX.rankMove();
      headingEl.textContent = finalList[0] ? `Winner: ${finalList[0].name}!` : 'Final Race Results';
    }, 1550);

    // Step 3: Fanfare + Confetti burst!
    setTimeout(() => {
      window.swipeSFX.fanfare();
      window.launchConfetti(document.getElementById('confettiCanvas'));
      revealAnimating = false;
    }, 2300);
  }
})();
