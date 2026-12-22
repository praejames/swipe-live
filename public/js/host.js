/* ==========================================================================
   Swipe Live — Host Teacher Console Controller
   ========================================================================== */

(() => {
  let state = null;
  let decks = [];
  let rosters = [];
  let historyList = [];
  let editingDeck = null;
  let editingRoster = { id: null, title: 'Class Groups', groups: [] };
  let lastAutoDownloadToken = 0;

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  // Tab Navigation
  document.querySelectorAll('.host-nav button').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('.host-nav button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.tab;
      ['live', 'decks', 'players', 'reports', 'settings'].forEach((t) => {
        document.getElementById(`tab-${t}`).classList.toggle('hidden', t !== tab);
      });
      if (tab === 'reports') loadHistory();
    };
  });

  // Open Projector Window (Electron dual-display OR browser popup/tab)
  document.getElementById('btnOpenProjector').onclick = async () => {
    if (window.swipeDesktop && window.swipeDesktop.isElectron) {
      const res = await window.swipeDesktop.openProjector();
      showToast(res.external ? 'Projector opened fullscreen on TV!' : 'Projector window opened.');
    } else {
      window.open('/projector.html', 'swipeProjector', 'width=1280,height=760');
    }
  };

  // WebSocket
  const sock = new SwipeSocket('host', {
    onMessage(msg) {
      if (msg.type === 'ERROR') {
        showToast(msg.error);
        return;
      }
      if (msg.type === 'AUTO_EXPORT_CSV') {
        const slug = (msg.deckTitle || 'swipe').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
        SwipeTemplates.triggerDownload(`${slug}-summary-${stamp}.csv`, msg.summaryCsv, 'text/csv;charset=utf-8');
        setTimeout(() => {
          SwipeTemplates.triggerDownload(`${slug}-detailed-${stamp}.csv`, msg.detailedCsv, 'text/csv;charset=utf-8');
        }, 350);
        showToast('Results CSV auto-downloaded!');
        loadHistory();
        return;
      }
      if (msg.type === 'STATE') {
        state = msg.payload;
        applyAppearance(state.settings);
        if (state.autoDownloadToken > lastAutoDownloadToken) {
          lastAutoDownloadToken = state.autoDownloadToken;
        }
        renderLiveState();
      }
    },
  });

  // Network QR info
  async function loadNetwork() {
    try {
      const info = await (await fetch('/api/network')).json();
      document.getElementById('hostJoinUrl').textContent = info.primaryUrl || `${location.origin}/play.html`;
      if (info.qrDataUrl) document.getElementById('hostQrImg').src = info.qrDataUrl;
    } catch (_) {
      // retry silently
    }
  }
  loadNetwork();
  setInterval(loadNetwork, 12000);

  // Load Decks & Rosters
  async function loadDecks() {
    decks = await (await fetch('/api/decks')).json();
    if (!editingDeck && decks.length) {
      editingDeck = JSON.parse(JSON.stringify(decks[0]));
    }
    renderDeckSelect();
    renderDeckLibrary();
    renderDeckEditor();
  }

  async function loadRosters() {
    rosters = await (await fetch('/api/rosters')).json();
    if ((!editingRoster.groups || !editingRoster.groups.length) && rosters.length) {
      editingRoster = JSON.parse(JSON.stringify(rosters[0]));
    }
    renderRosterLibrary();
    renderGroupsEditor();
  }

  async function loadHistory() {
    historyList = await (await fetch('/api/history')).json();
    renderHistory();
  }

  loadDecks();
  loadRosters();
  loadHistory();

  // ---- LIVE CONTROLS ----
  document.getElementById('btnHostMute').onclick = () => {
    if (!state) return;
    const next = !state.settings.soundMuted;
    sock.send({ type: 'HOST_UPDATE_SETTINGS', settings: { soundMuted: next } });
    window.swipeSFX.setMuted(next);
  };

  document.getElementById('btnStartGame').onclick = () => {
    window.swipeSFX.unlock();
    sock.send({ type: 'HOST_START_GAME' });
  };
  document.getElementById('btnPauseGame').onclick = () => sock.send({ type: 'HOST_PAUSE' });
  document.getElementById('btnResumeGame').onclick = () => sock.send({ type: 'HOST_RESUME' });
  document.getElementById('btnRevealWinners').onclick = () => {
    window.swipeSFX.unlock();
    sock.send({ type: 'HOST_REVEAL_WINNERS' });
  };
  document.getElementById('btnResetLobby').onclick = () => {
    if (confirm('Reset back to the lobby? Current scores will be cleared (past saved reports stay safe).')) {
      sock.send({ type: 'HOST_RESET' });
    }
  };

  document.getElementById('btnRevealAnswer').onclick = () => sock.send({ type: 'HOST_REVEAL_ANSWER' });
  document.getElementById('btnNextQuestion').onclick = () => sock.send({ type: 'HOST_NEXT_QUESTION' });

  document.querySelectorAll('#projectorBar button').forEach((btn) => {
    btn.onclick = () => sock.send({ type: 'HOST_PROJECTOR_MODE', mode: btn.dataset.pmode });
  });

  document.querySelectorAll('#modeGrid button').forEach((btn) => {
    btn.onclick = () => sock.send({ type: 'HOST_UPDATE_CONFIG', config: { mode: btn.dataset.mode } });
  });

  document.getElementById('selActiveDeck').onchange = (e) => {
    sock.send({ type: 'HOST_SELECT_DECK', deckId: e.target.value });
  };

  document.getElementById('chkLockRoom').onchange = (e) => {
    sock.send({ type: 'HOST_LOCK_ROOM', locked: e.target.checked });
  };

  // Config auto-sync helper
  function sendConfigPatch() {
    const timerMode = document.getElementById('cfgTimerMode').value;
    const duration = Number(document.getElementById('cfgDuration').value) || 20;
    const patch = {
      timerMode,
      questionsPerTurn: Number(document.getElementById('cfgPerTurn').value) || 1,
      turnOrder: document.getElementById('cfgTurnOrder').value,
      rightPoints: Number(document.getElementById('cfgRightPts').value),
      wrongPoints: Number(document.getElementById('cfgWrongPts').value),
      passPoints: Number(document.getElementById('cfgPassPts').value),
      revisitPercent: Number(document.getElementById('cfgRevisitPct').value),
      trashPoints: Number(document.getElementById('cfgTrashPts').value),
      speedBonusEnabled: document.getElementById('cfgSpeedEnabled').checked,
      speedMaxBonus: Number(document.getElementById('cfgSpeedMax').value),
      randomizeQuestions: document.getElementById('cfgRandomizeQ').checked,
    };
    if (timerMode === 'question') patch.questionDuration = duration;
    else patch.sessionDuration = duration;
    sock.send({ type: 'HOST_UPDATE_CONFIG', config: patch });
  }

  [
    'cfgTimerMode', 'cfgDuration', 'cfgPerTurn', 'cfgTurnOrder',
    'cfgRightPts', 'cfgWrongPts', 'cfgPassPts', 'cfgRevisitPct',
    'cfgTrashPts', 'cfgSpeedEnabled', 'cfgSpeedMax', 'cfgRandomizeQ',
  ].forEach((id) => {
    document.getElementById(id).onchange = sendConfigPatch;
  });

  function renderLiveState() {
    if (!state) return;
    document.getElementById('hostGameName').textContent = state.settings?.gameName || 'Swipe';
    document.getElementById('hostStatusChip').textContent = state.status.toUpperCase();
    document.getElementById('btnHostMute').textContent = state.settings?.soundMuted ? 'Muted' : 'SFX On';
    document.getElementById('chkLockRoom').checked = state.roomLocked;

    // Action buttons
    const s = state.status;
    document.getElementById('btnStartGame').classList.toggle('hidden', s !== 'lobby');
    document.getElementById('btnPauseGame').classList.toggle('hidden', s !== 'playing');
    document.getElementById('btnResumeGame').classList.toggle('hidden', s !== 'paused');
    document.getElementById('btnRevealWinners').classList.toggle('hidden', !(s === 'playing' || s === 'paused' || s === 'finished'));
    document.getElementById('btnResetLobby').classList.toggle('hidden', s === 'lobby');

    // Projector switcher active state
    document.querySelectorAll('#projectorBar button').forEach((b) => {
      b.classList.toggle('active', b.dataset.pmode === state.projectorMode);
    });

    // Mode cards
    document.querySelectorAll('#modeGrid button').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === state.config.mode);
    });

    const isPassMode = state.config.mode === 'everybody' || state.config.mode === 'group';
    document.getElementById('wrapQuestionsPerTurn').style.opacity = isPassMode ? '1' : '0.4';
    document.getElementById('wrapTurnOrder').style.opacity = isPassMode ? '1' : '0.4';

    // Sync config inputs if not focused
    const syncVal = (id, val) => {
      const el = document.getElementById(id);
      if (document.activeElement !== el) el.value = val;
    };
    syncVal('cfgTimerMode', state.config.timerMode);
    syncVal('cfgDuration', state.config.timerMode === 'question' ? state.config.questionDuration : state.config.sessionDuration);
    syncVal('cfgPerTurn', state.config.questionsPerTurn);
    syncVal('cfgTurnOrder', state.config.turnOrder);
    syncVal('cfgRightPts', state.config.rightPoints);
    syncVal('cfgWrongPts', state.config.wrongPoints);
    syncVal('cfgPassPts', state.config.passPoints);
    syncVal('cfgRevisitPct', state.config.revisitPercent);
    syncVal('cfgTrashPts', state.config.trashPoints);
    syncVal('cfgSpeedMax', state.config.speedMaxBonus);
    document.getElementById('cfgSpeedEnabled').checked = Boolean(state.config.speedBonusEnabled);
    document.getElementById('cfgRandomizeQ').checked = Boolean(state.config.randomizeQuestions);
    if (state.deck) syncVal('selActiveDeck', state.deck.id);

    // Parallel Mode Cue Card (Mac Presenter Only)
    const cueBox = document.getElementById('presenterCueBox');
    if (state.config.mode === 'parallel' && (s === 'playing' || s === 'paused')) {
      cueBox.classList.remove('hidden');
      const cq = state.currentQuestionFull;
      const nq = state.nextQuestionFull;
      document.getElementById('cueLabel').textContent = `Current Question (${state.parallelIndex + 1}/${state.totalQuestions})`;
      document.getElementById('cueText').textContent = cq ? cq.text : 'End of deck';
      document.getElementById('cueAnswer').textContent = cq ? `Answer: ${cq.answer === 'T' ? 'TRUE' : 'FALSE'}` : '—';
      document.getElementById('cueNextText').textContent = nq ? nq.text : 'Last question — next click finishes the round!';
    } else {
      cueBox.classList.add('hidden');
    }

    // Connected Players / Groups
    const list = state.standings || [];
    document.getElementById('lblPlayerCount').textContent = `${list.filter((p) => p.connected).length} online`;
    const playersHost = document.getElementById('hostPlayersList');
    if (!list.length) {
      playersHost.innerHTML = `<p style="color:var(--ink-secondary);font-size:0.86rem;margin:0">Waiting for players to scan the QR code…</p>`;
    } else {
      playersHost.innerHTML = list.map((p) => `
        <div class="player-row">
          <span class="color-dot" style="background:${p.color}"></span>
          <div style="min-width:0">
            <div style="display:flex;align-items:center;gap:0.4rem">
              <span class="status-dot ${p.connected ? 'online' : ''}"></span>
              <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(p.name)}</strong>
            </div>
            <div style="font-size:0.74rem;color:var(--ink-secondary)">
              ${p.stats.correct}R · ${p.stats.wrong}W · ${p.stats.passed}P · ${p.stats.trashed}T${p.currentStudentName && state.config.mode === 'group' ? ` · Next: ${escapeHtml(p.currentStudentName)}` : ''}
            </div>
          </div>
          <strong class="tabular" style="font-size:1rem">${p.score}</strong>
          <div class="row-wrap" style="gap:0.25rem">
            <button class="btn btn-sm btn-ghost" data-rename="${p.id}" data-cur="${escapeHtml(p.name)}" title="Rename">Edit</button>
            <button class="btn btn-sm btn-ghost btn-danger" data-kick="${p.id}" title="Kick">Kick</button>
          </div>
        </div>
      `).join('');

      playersHost.querySelectorAll('[data-kick]').forEach((b) => {
        b.onclick = () => sock.send({ type: 'HOST_KICK', participantId: b.dataset.kick });
      });
      playersHost.querySelectorAll('[data-rename]').forEach((b) => {
        b.onclick = () => {
          const next = prompt('Rename participant:', b.dataset.cur);
          if (next && next.trim()) sock.send({ type: 'HOST_RENAME', participantId: b.dataset.rename, name: next.trim() });
        };
      });
    }

    // Analytics table
    const aBody = document.getElementById('analyticsBody');
    aBody.innerHTML = (state.questionAnalytics || []).map((q) => `
      <tr>
        <td class="tabular">${q.index}</td>
        <td>${escapeHtml(q.text)}</td>
        <td><span class="chip ${q.answer === 'T' ? 'chip-true' : 'chip-false'}">${q.answer === 'T' ? 'True' : 'False'}</span></td>
        <td class="tabular">${q.correct}</td>
        <td class="tabular">${q.wrong}</td>
        <td class="tabular">${q.passed}</td>
        <td class="tabular">${q.trashed}</td>
        <td class="tabular">${q.timedOut}</td>
      </tr>
    `).join('') || `<tr><td colspan="8" style="color:var(--ink-secondary)">No answers recorded yet.</td></tr>`;

    // Sync Settings Tab
    const inpName = document.getElementById('inpGameName');
    if (document.activeElement !== inpName) inpName.value = state.settings?.gameName || 'Swipe';
    document.querySelectorAll('#accentSwatches .swatch').forEach((sw) => {
      sw.classList.toggle('active', sw.dataset.accent === state.settings?.accent);
    });
  }

  // ---- DECKS TAB ----
  function renderDeckSelect() {
    const sel = document.getElementById('selActiveDeck');
    sel.innerHTML = decks.map((d) => `<option value="${d.id}">${escapeHtml(d.title)} (${d.questions.length} Q)</option>`).join('');
    if (state?.deck) sel.value = state.deck.id;
  }

  function renderDeckLibrary() {
    const host = document.getElementById('deckLibraryList');
    host.innerHTML = decks.map((d) => `
      <div class="deck-item ${editingDeck?.id === d.id ? 'active' : ''}" data-deck="${d.id}">
        <strong style="display:block;font-size:0.9rem">${escapeHtml(d.title)}</strong>
        <span style="font-size:0.76rem;color:var(--ink-secondary)">${d.questions.length} questions</span>
      </div>
    `).join('') || `<p style="font-size:0.84rem;color:var(--ink-secondary)">No decks yet.</p>`;

    host.querySelectorAll('[data-deck]').forEach((el) => {
      el.onclick = () => {
        const found = decks.find((d) => d.id === el.dataset.deck);
        if (found) {
          editingDeck = JSON.parse(JSON.stringify(found));
          sock.send({ type: 'HOST_SELECT_DECK', deckId: found.id });
          renderDeckLibrary();
          renderDeckEditor();
        }
      };
    });
  }

  function renderDeckEditor() {
    if (!editingDeck) return;
    document.getElementById('inpDeckTitle').value = editingDeck.title || '';
    const host = document.getElementById('deckQuestionsEditor');
    host.innerHTML = (editingDeck.questions || []).map((q, idx) => `
      <div class="q-editor-row">
        <span class="tabular" style="font-weight:700;color:var(--ink-muted)">${idx + 1}</span>
        <input class="input" data-qfield="text" data-idx="${idx}" value="${escapeHtml(q.text)}" placeholder="Question statement…">
        <select class="select" data-qfield="answer" data-idx="${idx}">
          <option value="T" ${q.answer === 'T' ? 'selected' : ''}>True</option>
          <option value="F" ${q.answer === 'F' ? 'selected' : ''}>False</option>
        </select>
        <input class="input tabular" type="number" data-qfield="rightPoints" data-idx="${idx}" value="${q.rightPoints ?? ''}" placeholder="+Pts">
        <input class="input tabular" type="number" data-qfield="wrongPoints" data-idx="${idx}" value="${q.wrongPoints ?? ''}" placeholder="-Pen">
        <input class="input tabular" type="number" data-qfield="trashPoints" data-idx="${idx}" value="${q.trashPoints ?? ''}" placeholder="Trash">
        <button class="btn btn-sm btn-ghost btn-danger" data-qdel="${idx}">✕</button>
      </div>
    `).join('');

    host.querySelectorAll('[data-qfield]').forEach((el) => {
      el.onchange = () => {
        const idx = Number(el.dataset.idx);
        const f = el.dataset.qfield;
        if (f === 'text' || f === 'answer') editingDeck.questions[idx][f] = el.value;
        else editingDeck.questions[idx][f] = el.value === '' ? null : Number(el.value);
      };
    });
    host.querySelectorAll('[data-qdel]').forEach((btn) => {
      btn.onclick = () => {
        editingDeck.questions.splice(Number(btn.dataset.qdel), 1);
        renderDeckEditor();
      };
    });
  }

  document.getElementById('btnNewDeck').onclick = () => {
    editingDeck = {
      id: null,
      title: 'New Quiz Deck',
      questions: [{ id: `q-${Date.now()}`, text: 'Enter your True/False statement here.', answer: 'T', rightPoints: null, wrongPoints: null, trashPoints: null }],
    };
    renderDeckEditor();
  };

  document.getElementById('btnAddQuestion').onclick = () => {
    if (!editingDeck) return;
    editingDeck.questions.push({ id: `q-${Date.now()}`, text: '', answer: 'T', rightPoints: null, wrongPoints: null, trashPoints: null });
    renderDeckEditor();
  };

  document.getElementById('btnSaveDeck').onclick = async () => {
    if (!editingDeck) return;
    editingDeck.title = document.getElementById('inpDeckTitle').value.trim() || 'Untitled Deck';
    const saved = await (await fetch('/api/decks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editingDeck),
    })).json();
    editingDeck = JSON.parse(JSON.stringify(saved));
    await loadDecks();
    sock.send({ type: 'HOST_SELECT_DECK', deckId: saved.id });
    showToast('Deck saved!');
  };

  document.getElementById('btnDeleteDeck').onclick = async () => {
    if (!editingDeck || !editingDeck.id) return;
    if (!confirm(`Delete "${editingDeck.title}"?`)) return;
    await fetch(`/api/decks/${editingDeck.id}`, { method: 'DELETE' });
    editingDeck = null;
    await loadDecks();
    showToast('Deck deleted.');
  };

  document.getElementById('btnImportDeck').onclick = () => document.getElementById('inpImportDeckFile').click();
  document.getElementById('inpImportDeckFile').onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const qs = SwipeTemplates.parseSimpleQuestions(reader.result, file.name);
      if (!qs.length) { showToast('No valid questions found in file.'); return; }
      editingDeck = {
        id: null,
        title: file.name.replace(/\.(txt|csv)$/i, ''),
        questions: qs,
      };
      renderDeckEditor();
      showToast(`Imported ${qs.length} questions! Click Save Deck.`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  document.getElementById('btnExportDeck').onclick = () => {
    if (!editingDeck) return;
    SwipeTemplates.triggerDownload(`${(editingDeck.title || 'deck').replace(/\s+/g, '_')}.txt`, SwipeTemplates.exportDeckToTxt(editingDeck));
  };

  // ---- PLAYERS & GROUPS TAB ----
  function renderRosterLibrary() {
    const host = document.getElementById('rosterLibraryList');
    host.innerHTML = rosters.map((r) => `
      <div class="deck-item ${editingRoster?.id === r.id ? 'active' : ''}" data-roster="${r.id}">
        <strong style="display:block;font-size:0.9rem">${escapeHtml(r.title)}</strong>
        <span style="font-size:0.76rem;color:var(--ink-secondary)">${r.groups.length} groups</span>
      </div>
    `).join('');

    host.querySelectorAll('[data-roster]').forEach((el) => {
      el.onclick = () => {
        const found = rosters.find((r) => r.id === el.dataset.roster);
        if (found) {
          editingRoster = JSON.parse(JSON.stringify(found));
          sock.send({ type: 'HOST_SELECT_ROSTER', rosterId: found.id });
          renderRosterLibrary();
          renderGroupsEditor();
        }
      };
    });
  }

  function renderGroupsEditor() {
    document.getElementById('inpRosterTitle').value = editingRoster.title || '';
    const host = document.getElementById('groupsEditorGrid');
    host.innerHTML = (editingRoster.groups || []).map((g, idx) => `
      <div class="group-edit-card" style="border-top-color:${g.color}">
        <div style="display:flex;gap:0.4rem;align-items:center">
          <input class="input" data-gname="${idx}" value="${escapeHtml(g.name)}" style="font-weight:700">
          <button class="btn btn-sm btn-ghost btn-danger" data-gdel="${idx}">✕</button>
        </div>
        <textarea class="textarea" data-gmembers="${idx}" placeholder="One student name per line…">${escapeHtml((g.members || []).join('\n'))}</textarea>
      </div>
    `).join('');

    host.querySelectorAll('[data-gname]').forEach((el) => {
      el.onchange = () => { editingRoster.groups[Number(el.dataset.gname)].name = el.value.trim() || `Group ${Number(el.dataset.gname) + 1}`; };
    });
    host.querySelectorAll('[data-gmembers]').forEach((el) => {
      el.onchange = () => {
        editingRoster.groups[Number(el.dataset.gmembers)].members = el.value.split('\n').map((s) => s.trim()).filter(Boolean);
      };
    });
    host.querySelectorAll('[data-gdel]').forEach((btn) => {
      btn.onclick = () => {
        editingRoster.groups.splice(Number(btn.dataset.gdel), 1);
        renderGroupsEditor();
      };
    });
  }

  document.getElementById('btnAddGroup').onclick = () => {
    if (editingRoster.groups.length >= 10) { showToast('Maximum 10 groups supported.'); return; }
    const idx = editingRoster.groups.length;
    editingRoster.groups.push({
      id: `g-${Date.now()}`,
      name: `Group ${idx + 1}`,
      color: SwipeTemplates.PALETTE[idx % SwipeTemplates.PALETTE.length],
      members: [],
    });
    renderGroupsEditor();
  };

  document.getElementById('btnRandomizeGroups').onclick = () => {
    const raw = document.getElementById('txtPasteStudents').value;
    const parsed = SwipeTemplates.parsePlayersOrGroups(raw);
    const names = parsed.hasGroups ? parsed.groups.flatMap((g) => g.members) : parsed.names;
    if (!names.length) { showToast('Paste student names first (one per line).'); return; }
    const count = Number(document.getElementById('inpGroupCount').value) || 4;
    editingRoster.groups = SwipeTemplates.randomizeIntoGroups(names, count);
    renderGroupsEditor();
    sock.send({ type: 'HOST_UPDATE_GROUPS', groups: editingRoster.groups });
    showToast(`Randomized ${names.length} students into ${editingRoster.groups.length} groups!`);
  };

  document.getElementById('btnSaveRoster').onclick = async () => {
    editingRoster.title = document.getElementById('inpRosterTitle').value.trim() || 'Class Roster';
    const saved = await (await fetch('/api/rosters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editingRoster),
    })).json();
    editingRoster = JSON.parse(JSON.stringify(saved));
    await loadRosters();
    showToast('Roster saved & applied to live game!');
  };

  document.getElementById('btnShowLineupNow').onclick = () => {
    sock.send({ type: 'HOST_UPDATE_GROUPS', groups: editingRoster.groups });
    sock.send({ type: 'HOST_PROJECTOR_MODE', mode: 'lineup' });
    showToast('Projector now showing Group Lineup!');
  };

  document.getElementById('btnImportRoster').onclick = () => document.getElementById('inpImportRosterFile').click();
  document.getElementById('inpImportRosterFile').onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = SwipeTemplates.parsePlayersOrGroups(reader.result);
      if (parsed.hasGroups) {
        editingRoster = { id: null, title: file.name.replace(/\.txt$/i, ''), groups: parsed.groups };
        renderGroupsEditor();
        showToast(`Loaded ${parsed.groups.length} groups! Click Save & Apply.`);
      } else {
        document.getElementById('txtPasteStudents').value = parsed.names.join('\n');
        showToast(`Loaded ${parsed.names.length} names. Pick group count & click Randomize Groups.`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  document.getElementById('btnExportRoster').onclick = () => {
    SwipeTemplates.triggerDownload(`${(editingRoster.title || 'groups').replace(/\s+/g, '_')}.txt`, SwipeTemplates.exportGroupsToTxt(editingRoster.groups));
  };

  // ---- REPORTS HISTORY ----
  function renderHistory() {
    const host = document.getElementById('historyList');
    if (!historyList.length) {
      host.innerHTML = `<p style="color:var(--ink-secondary);font-size:0.88rem;margin:0">Past game reports will appear here automatically after you reveal winners.</p>`;
      return;
    }
    host.innerHTML = historyList.map((h) => `
      <div class="player-row" style="grid-template-columns:1fr auto auto">
        <div>
          <strong>${escapeHtml(h.deckTitle)}</strong>
          <div style="font-size:0.76rem;color:var(--ink-secondary)">${new Date(h.timestamp).toLocaleString()} · ${escapeHtml(h.mode)} · Top: ${escapeHtml(h.standings?.[0]?.name || '—')} (${h.standings?.[0]?.score ?? 0} pts)</div>
        </div>
        <button class="btn btn-sm" data-hsum="${h.id}">Summary CSV</button>
        <button class="btn btn-sm" data-hdet="${h.id}">Detailed CSV</button>
      </div>
    `).join('');

    host.querySelectorAll('[data-hsum]').forEach((b) => {
      b.onclick = () => {
        const entry = historyList.find((h) => h.id === b.dataset.hsum);
        if (entry) SwipeTemplates.triggerDownload(`${entry.id}-summary.csv`, entry.summaryCsv, 'text/csv');
      };
    });
    host.querySelectorAll('[data-hdet]').forEach((b) => {
      b.onclick = () => {
        const entry = historyList.find((h) => h.id === b.dataset.hdet);
        if (entry) SwipeTemplates.triggerDownload(`${entry.id}-detailed.csv`, entry.detailedCsv, 'text/csv');
      };
    });
  }

  // ---- SETTINGS TAB ----
  document.getElementById('btnThemeLight').onclick = () => sock.send({ type: 'HOST_UPDATE_SETTINGS', settings: { theme: 'light' } });
  document.getElementById('btnThemeDark').onclick = () => sock.send({ type: 'HOST_UPDATE_SETTINGS', settings: { theme: 'dark' } });
  document.querySelectorAll('#accentSwatches .swatch').forEach((sw) => {
    sw.onclick = () => sock.send({ type: 'HOST_UPDATE_SETTINGS', settings: { accent: sw.dataset.accent } });
  });
  document.getElementById('btnSaveSettings').onclick = () => {
    const gameName = document.getElementById('inpGameName').value.trim() || 'Swipe';
    sock.send({ type: 'HOST_UPDATE_SETTINGS', settings: { gameName } });
    showToast('Appearance saved!');
  };
  document.querySelectorAll('[data-testsfx]').forEach((b) => {
    b.onclick = () => {
      window.swipeSFX.unlock();
      window.swipeSFX.setMuted(false);
      window.swipeSFX.playByName(b.dataset.testsfx);
    };
  });
})();
