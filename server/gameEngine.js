const crypto = require('crypto');

const GROUP_COLORS = [
  '#C85A32', // Terracotta
  '#2563EB', // Ocean Cobalt
  '#15803D', // Forest Emerald
  '#C27803', // Amber Gold
  '#BE123C', // Crimson Rose
  '#0F766E', // Deep Teal
  '#E15B64', // Warm Coral
  '#4353A3', // Slate Indigo
  '#5E7A2B', // Moss Olive
  '#9A5B2A', // Copper Bronze
];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function escapeCsv(val) {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

class GameEngine {
  constructor(storage, onChange) {
    this.storage = storage;
    this.onChange = onChange;
    this.tickTimer = null;

    this.state = {
      status: 'lobby', // lobby | playing | paused | finished | revealed
      projectorMode: 'lobby', // lobby | lineup | live | mystery | reveal
      roomLocked: false,
      sessionId: null,
      startedAt: null,
      pausedAt: null,
      sessionDeadline: null,
      parallelIndex: 0,
      parallelDeadline: null,
      parallelRevealedAnswer: false,
      lastEvent: null,
      config: {
        mode: 'group', // everybody | group | fast | parallel
        timerMode: 'question', // question | session
        questionDuration: 20, // seconds
        sessionDuration: 180, // seconds
        questionsPerTurn: 1, // pass device after X questions
        turnOrder: 'sequential', // sequential | any
        rightPoints: 10,
        wrongPoints: -5,
        passPoints: 0,
        revisitPercent: 50, // % of rightPoints when answered on revisit
        trashPoints: 0,
        speedBonusEnabled: true,
        speedMaxBonus: 5,
        randomizeQuestions: false,
      },
      deck: null,
      groups: [], // configured groups from roster (max 10)
      flatStudents: [], // used in everybody mode
      participants: {}, // id -> participant runtime object
      logs: [], // all answer events for analytics + CSV
      reportId: null,
      revealOrder: [], // ordered array of participant IDs when revealed
      autoDownloadToken: 0,
    };

    const decks = storage.listDecks();
    if (decks.length > 0) this.state.deck = decks[0];
    const rosters = storage.listRosters();
    if (rosters.length > 0) {
      this.applyRoster(rosters[0]);
    }
  }

  startTicker() {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => this.onTick(), 250);
  }

  stopTicker() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  emit(event = null) {
    if (event) {
      this.state.lastEvent = { ...event, ts: Date.now(), seq: Math.random().toString(36).slice(2, 8) };
    }
    if (this.onChange) this.onChange(this.state.lastEvent);
  }

  applyRoster(roster) {
    const groups = (roster.groups || []).slice(0, 10).map((g, i) => ({
      id: g.id || `g-${i + 1}`,
      name: g.name || `Group ${i + 1}`,
      color: g.color || GROUP_COLORS[i % GROUP_COLORS.length],
      members: [...(g.members || [])],
    }));
    this.state.groups = groups;
    this.state.flatStudents = groups.flatMap((g) => g.members);
    if (this.state.status === 'lobby') {
      this.syncLobbySlots();
    }
  }

  setDeck(deck) {
    this.state.deck = deck;
    this.emit({ type: 'DECK_UPDATED' });
  }

  updateConfig(partial) {
    const c = this.state.config;
    const allowed = [
      'mode', 'timerMode', 'questionDuration', 'sessionDuration',
      'questionsPerTurn', 'turnOrder', 'rightPoints', 'wrongPoints',
      'passPoints', 'revisitPercent', 'trashPoints', 'speedBonusEnabled',
      'speedMaxBonus', 'randomizeQuestions',
    ];
    for (const key of allowed) {
      if (partial[key] !== undefined) c[key] = partial[key];
    }
    c.questionDuration = Math.max(5, Math.min(300, Number(c.questionDuration) || 20));
    c.sessionDuration = Math.max(20, Math.min(3600, Number(c.sessionDuration) || 180));
    c.questionsPerTurn = Math.max(1, Math.min(50, Number(c.questionsPerTurn) || 1));
    c.rightPoints = Number(c.rightPoints);
    if (!Number.isFinite(c.rightPoints)) c.rightPoints = 10;
    c.wrongPoints = Number(c.wrongPoints);
    if (!Number.isFinite(c.wrongPoints)) c.wrongPoints = -5;
    c.passPoints = Number(c.passPoints);
    if (!Number.isFinite(c.passPoints)) c.passPoints = 0;
    c.revisitPercent = Math.max(0, Math.min(100, Number(c.revisitPercent) || 50));
    c.trashPoints = Number(c.trashPoints);
    if (!Number.isFinite(c.trashPoints)) c.trashPoints = 0;
    c.speedMaxBonus = Math.max(0, Math.min(50, Number(c.speedMaxBonus) || 0));

    if (this.state.status === 'lobby') {
      this.syncLobbySlots();
    }
    this.emit({ type: 'CONFIG_UPDATED' });
  }

  syncLobbySlots() {
    const mode = this.state.config.mode;
    if (mode === 'group') {
      const next = {};
      this.state.groups.forEach((g, idx) => {
        const existing = Object.values(this.state.participants).find((p) => p.groupId === g.id);
        next[g.id] = existing ? {
          ...existing,
          name: g.name,
          color: g.color,
          members: [...g.members],
        } : this.makeParticipant({
          id: g.id,
          groupId: g.id,
          name: g.name,
          color: g.color || GROUP_COLORS[idx % GROUP_COLORS.length],
          members: [...g.members],
          connected: false,
          isSlot: true,
        });
      });
      this.state.participants = next;
    } else if (mode === 'everybody') {
      const existing = this.state.participants['class-device'];
      this.state.participants = {
        'class-device': existing ? {
          ...existing,
          members: [...this.state.flatStudents],
        } : this.makeParticipant({
          id: 'class-device',
          name: 'Class Shared Device',
          color: GROUP_COLORS[0],
          members: [...this.state.flatStudents],
          connected: false,
          isSlot: true,
        }),
      };
    } else {
      // fast or parallel: keep connected human players, drop placeholder group slots
      const next = {};
      for (const [id, p] of Object.entries(this.state.participants)) {
        if (!p.isSlot) next[id] = p;
      }
      this.state.participants = next;
    }
  }

  makeParticipant({ id, groupId = null, name, color, members = [], connected = true, isSlot = false }) {
    return {
      id,
      groupId,
      name,
      color: color || GROUP_COLORS[0],
      members,
      connected,
      isSlot,
      joinedAt: Date.now(),
      score: 0,
      stats: { correct: 0, wrong: 0, passed: 0, trashed: 0, timedOut: 0 },
      queue: [],
      completedCount: 0,
      finished: false,
      currentMemberIndex: 0,
      currentStudentName: members[0] || name,
      playedInRound: [],
      turnAnsweredCount: 0,
      waitingForReady: false,
      questionStartedAt: null,
      questionDeadline: null,
      lastAnsweredParallelIdx: -1,
      lastOutcome: null,
    };
  }

  setRoomLocked(locked) {
    this.state.roomLocked = Boolean(locked);
    this.emit({ type: 'ROOM_LOCKED', locked: this.state.roomLocked });
  }

  setProjectorMode(mode) {
    const allowed = ['lobby', 'lineup', 'live', 'mystery', 'reveal'];
    if (!allowed.includes(mode)) return;
    this.state.projectorMode = mode;
    this.emit({ type: 'PROJECTOR_MODE', mode });
  }

  joinParticipant({ name, groupId, reconnectId }) {
    const mode = this.state.config.mode;

    // Seamless reconnection by participant id
    if (reconnectId && this.state.participants[reconnectId]) {
      const p = this.state.participants[reconnectId];
      p.connected = true;
      this.emit({ type: 'PLAYER_RECONNECTED', id: p.id, name: p.name });
      return { ok: true, participantId: p.id, participant: this.serializeParticipantForPlayer(p) };
    }

    if (mode === 'group') {
      const p = this.state.participants[groupId];
      if (!p) return { ok: false, error: 'Please select a valid group.' };
      if (this.state.roomLocked && !p.connected) return { ok: false, error: 'Room is locked by the teacher.' };
      p.connected = true;
      this.emit({ type: 'PLAYER_JOINED', id: p.id, name: p.name });
      return { ok: true, participantId: p.id, participant: this.serializeParticipantForPlayer(p) };
    }

    if (mode === 'everybody') {
      const p = this.state.participants['class-device'];
      if (!p) return { ok: false, error: 'Class device slot is unavailable.' };
      p.connected = true;
      this.emit({ type: 'PLAYER_JOINED', id: p.id, name: p.name });
      return { ok: true, participantId: p.id, participant: this.serializeParticipantForPlayer(p) };
    }

    // fast or parallel
    if (this.state.roomLocked) {
      return { ok: false, error: 'Room is locked by the teacher.' };
    }
    const cleanName = String(name || '').trim().slice(0, 32);
    if (!cleanName) return { ok: false, error: 'Please enter your name.' };

    const count = Object.keys(this.state.participants).length;
    const id = `p-${crypto.randomUUID().slice(0, 8)}`;
    const color = GROUP_COLORS[count % GROUP_COLORS.length];
    const p = this.makeParticipant({ id, name: cleanName, color, members: [cleanName], connected: true });

    // If joining mid-game during fast/parallel (only if unlocked)
    if (this.state.status === 'playing' || this.state.status === 'paused') {
      this.initParticipantQueue(p);
    }

    this.state.participants[id] = p;
    this.emit({ type: 'PLAYER_JOINED', id: p.id, name: p.name });
    return { ok: true, participantId: p.id, participant: this.serializeParticipantForPlayer(p) };
  }

  disconnectSocket(participantId) {
    const p = this.state.participants[participantId];
    if (!p) return;
    p.connected = false;
    this.emit({ type: 'PLAYER_LEFT', id: p.id, name: p.name });
  }

  kickParticipant(participantId) {
    const p = this.state.participants[participantId];
    if (!p) return false;
    if (p.isSlot) {
      p.connected = false;
    } else {
      delete this.state.participants[participantId];
    }
    this.emit({ type: 'PLAYER_KICKED', id: participantId, name: p.name });
    return true;
  }

  renameParticipant(participantId, newName) {
    const p = this.state.participants[participantId];
    if (!p) return false;
    const clean = String(newName || '').trim().slice(0, 36);
    if (!clean) return false;
    p.name = clean;
    if (!p.members.length || p.members.length === 1) p.currentStudentName = clean;
    this.emit({ type: 'PLAYER_RENAMED', id: p.id, name: clean });
    return true;
  }

  initParticipantQueue(p) {
    const rawQuestions = (this.state.deck && this.state.deck.questions) ? this.state.deck.questions : [];
    const base = rawQuestions.map((q, idx) => ({
      index: idx + 1,
      id: q.id,
      text: q.text,
      answer: q.answer,
      rightPoints: q.rightPoints !== null && q.rightPoints !== undefined ? q.rightPoints : this.state.config.rightPoints,
      wrongPoints: q.wrongPoints !== null && q.wrongPoints !== undefined ? q.wrongPoints : this.state.config.wrongPoints,
      trashPoints: q.trashPoints !== null && q.trashPoints !== undefined ? q.trashPoints : this.state.config.trashPoints,
      deferredOnce: false,
    }));

    p.queue = (this.state.config.mode === 'fast' || this.state.config.randomizeQuestions)
      ? shuffle(base)
      : base;
    p.score = 0;
    p.stats = { correct: 0, wrong: 0, passed: 0, trashed: 0, timedOut: 0 };
    p.completedCount = 0;
    p.finished = p.queue.length === 0;
    p.currentMemberIndex = 0;
    p.playedInRound = p.members.length ? [0] : [];
    p.currentStudentName = p.members[0] || p.name;
    p.turnAnsweredCount = 0;
    p.waitingForReady = (this.state.config.mode === 'everybody' || this.state.config.mode === 'group') && p.members.length > 0;
    p.questionStartedAt = null;
    p.questionDeadline = null;
    p.lastAnsweredParallelIdx = -1;
    p.lastOutcome = null;
  }

  startGame() {
    if (!this.state.deck || !this.state.deck.questions || this.state.deck.questions.length === 0) {
      return { ok: false, error: 'Add at least one question before starting.' };
    }

    const mode = this.state.config.mode;
    const now = Date.now();

    if (mode === 'group' && Object.keys(this.state.participants).length === 0) {
      this.syncLobbySlots();
    }
    if (mode === 'everybody' && Object.keys(this.state.participants).length === 0) {
      this.syncLobbySlots();
    }

    this.state.status = 'playing';
    this.state.projectorMode = 'live';
    this.state.sessionId = `sess-${now}`;
    this.state.startedAt = now;
    this.state.pausedAt = null;
    this.state.logs = [];
    this.state.revealOrder = [];
    this.state.parallelIndex = 0;
    this.state.parallelRevealedAnswer = false;

    if (this.state.config.timerMode === 'session') {
      this.state.sessionDeadline = now + this.state.config.sessionDuration * 1000;
    } else {
      this.state.sessionDeadline = null;
    }

    if (mode === 'parallel' && this.state.config.timerMode === 'question') {
      this.state.parallelDeadline = now + this.state.config.questionDuration * 1000;
    } else {
      this.state.parallelDeadline = null;
    }

    Object.values(this.state.participants).forEach((p) => {
      this.initParticipantQueue(p);
      if (!p.waitingForReady && !p.finished && this.state.config.timerMode === 'question' && mode !== 'parallel') {
        p.questionStartedAt = now;
        p.questionDeadline = now + this.state.config.questionDuration * 1000;
      } else if (mode === 'parallel') {
        p.questionStartedAt = now;
        p.questionDeadline = this.state.parallelDeadline;
      }
    });

    this.startTicker();
    this.emit({ type: 'GAME_STARTED', mode });
    return { ok: true };
  }

  pauseGame() {
    if (this.state.status !== 'playing') return;
    this.state.status = 'paused';
    this.state.pausedAt = Date.now();
    this.emit({ type: 'GAME_PAUSED' });
  }

  resumeGame() {
    if (this.state.status !== 'paused') return;
    const now = Date.now();
    const delta = this.state.pausedAt ? now - this.state.pausedAt : 0;
    this.state.status = 'playing';
    this.state.pausedAt = null;

    if (this.state.sessionDeadline) this.state.sessionDeadline += delta;
    if (this.state.parallelDeadline) this.state.parallelDeadline += delta;
    Object.values(this.state.participants).forEach((p) => {
      if (p.questionDeadline) p.questionDeadline += delta;
      if (p.questionStartedAt) p.questionStartedAt += delta;
    });
    this.emit({ type: 'GAME_RESUMED' });
  }

  confirmReady(participantId, chosenStudentName = null) {
    const p = this.state.participants[participantId];
    if (!p || this.state.status !== 'playing') return { ok: false };
    if (chosenStudentName && p.members.includes(chosenStudentName)) {
      const idx = p.members.indexOf(chosenStudentName);
      p.currentMemberIndex = idx;
      p.currentStudentName = chosenStudentName;
      if (!p.playedInRound.includes(idx)) p.playedInRound.push(idx);
    }
    p.waitingForReady = false;
    p.turnAnsweredCount = 0;
    const now = Date.now();
    p.questionStartedAt = now;
    if (this.state.config.timerMode === 'question' && this.state.config.mode !== 'parallel') {
      p.questionDeadline = now + this.state.config.questionDuration * 1000;
    }
    this.emit({ type: 'STUDENT_READY', id: p.id, student: p.currentStudentName });
    return { ok: true };
  }

  computeSpeedBonus(startedAt) {
    if (!this.state.config.speedBonusEnabled || !this.state.config.speedMaxBonus) return 0;
    const now = Date.now();
    const elapsedSec = startedAt ? Math.max(0, (now - startedAt) / 1000) : 0;
    const windowSec = this.state.config.timerMode === 'question' ? this.state.config.questionDuration : 12;
    const ratio = Math.max(0, 1 - elapsedSec / Math.max(1, windowSec));
    return Math.round(this.state.config.speedMaxBonus * ratio);
  }

  submitSwipe(participantId, direction) {
    // direction: 'T' (right) | 'F' (left) | 'UP' (pass/revisit) | 'DOWN' (trash/give up) | 'TIMEOUT'
    if (this.state.status !== 'playing') return { ok: false, error: 'Game is not active.' };
    const p = this.state.participants[participantId];
    if (!p || p.finished || p.waitingForReady) return { ok: false };

    const mode = this.state.config.mode;
    const now = Date.now();

    let item = null;
    if (mode === 'parallel') {
      if (p.lastAnsweredParallelIdx === this.state.parallelIndex) {
        return { ok: false, error: 'Already answered this question.' };
      }
      const rawQ = this.state.deck.questions[this.state.parallelIndex];
      if (!rawQ) return { ok: false };
      item = {
        index: this.state.parallelIndex + 1,
        id: rawQ.id,
        text: rawQ.text,
        answer: rawQ.answer,
        rightPoints: rawQ.rightPoints !== null && rawQ.rightPoints !== undefined ? rawQ.rightPoints : this.state.config.rightPoints,
        wrongPoints: rawQ.wrongPoints !== null && rawQ.wrongPoints !== undefined ? rawQ.wrongPoints : this.state.config.wrongPoints,
        trashPoints: rawQ.trashPoints !== null && rawQ.trashPoints !== undefined ? rawQ.trashPoints : this.state.config.trashPoints,
        deferredOnce: false,
      };
    } else {
      item = p.queue[0];
      if (!item) return { ok: false };
    }

    const elapsedSec = p.questionStartedAt ? Number(((now - p.questionStartedAt) / 1000).toFixed(2)) : 0;

    // UP = Pass / Come back later (allowed ONCE only, NOT in parallel mode)
    if (direction === 'UP') {
      if (mode === 'parallel' || item.deferredOnce) {
        return { ok: false, error: 'This question can only be passed once.' };
      }
      p.queue.shift();
      item.deferredOnce = true;
      p.queue.push(item); // Always pushed to the very end!
      const pts = Number(this.state.config.passPoints) || 0;
      p.score += pts;
      p.stats.passed += 1;
      p.lastOutcome = { outcome: 'PASSED', points: pts, ts: now };
      this.state.logs.push({
        timestamp: new Date(now).toISOString(),
        mode,
        participant: p.name,
        student: p.currentStudentName,
        questionIndex: item.index,
        questionText: item.text,
        correctAnswer: item.answer,
        action: 'UP',
        outcome: 'PASSED',
        isRevisit: false,
        points: pts,
        timeSec: elapsedSec,
      });

      this.afterCardAction(p, /* countsAsCompleted */ false);
      this.emit({ type: 'SWIPE', id: p.id, name: p.name, outcome: 'PASSED', points: pts });
      return { ok: true, outcome: 'PASSED', points: pts };
    }

    // Consume card for T / F / DOWN / TIMEOUT
    if (mode === 'parallel') {
      p.lastAnsweredParallelIdx = this.state.parallelIndex;
    } else {
      p.queue.shift();
    }

    let outcome = 'WRONG';
    let points = 0;

    if (direction === 'TIMEOUT') {
      outcome = 'TIMED_OUT';
      points = 0;
      p.stats.timedOut += 1;
    } else if (direction === 'DOWN') {
      outcome = 'TRASHED';
      points = Number(item.trashPoints ?? this.state.config.trashPoints) || 0;
      p.stats.trashed += 1;
    } else if (direction === item.answer) {
      outcome = 'CORRECT';
      const base = Number(item.rightPoints ?? this.state.config.rightPoints) || 0;
      const mult = item.deferredOnce ? (this.state.config.revisitPercent / 100) : 1;
      const speed = this.computeSpeedBonus(p.questionStartedAt);
      points = Math.round(base * mult) + (item.deferredOnce ? 0 : speed);
      p.stats.correct += 1;
    } else {
      outcome = 'WRONG';
      const rawWrong = Number(item.wrongPoints ?? this.state.config.wrongPoints);
      points = Number.isFinite(rawWrong) ? (rawWrong > 0 ? -rawWrong : rawWrong) : -5;
      p.stats.wrong += 1;
    }

    p.score += points;
    p.completedCount += 1;
    p.lastOutcome = { outcome, points, correctAnswer: item.answer, ts: now };

    this.state.logs.push({
      timestamp: new Date(now).toISOString(),
      mode,
      participant: p.name,
      student: p.currentStudentName,
      questionIndex: item.index,
      questionText: item.text,
      correctAnswer: item.answer,
      action: direction,
      outcome,
      isRevisit: Boolean(item.deferredOnce),
      points,
      timeSec: elapsedSec,
    });

    this.afterCardAction(p, /* countsAsCompleted */ true);
    this.emit({ type: 'SWIPE', id: p.id, name: p.name, outcome, points });

    this.checkAllFinished();
    return { ok: true, outcome, points, correctAnswer: item.answer };
  }

  afterCardAction(p, countsAsCompleted) {
    const mode = this.state.config.mode;
    const now = Date.now();

    if (mode === 'parallel') {
      if (p.completedCount >= (this.state.deck?.questions?.length || 0)) {
        p.finished = true;
      }
      return;
    }

    if (p.queue.length === 0) {
      p.finished = true;
      p.questionDeadline = null;
      return;
    }

    if (countsAsCompleted) {
      p.turnAnsweredCount += 1;
    }

    // Check if pass-the-device handoff is triggered
    if ((mode === 'everybody' || mode === 'group') && p.members.length > 1) {
      if (p.turnAnsweredCount >= this.state.config.questionsPerTurn) {
        p.waitingForReady = true;
        p.turnAnsweredCount = 0;
        p.questionDeadline = null;
        p.questionStartedAt = null;

        if (this.state.config.turnOrder === 'sequential') {
          p.currentMemberIndex = (p.currentMemberIndex + 1) % p.members.length;
          p.currentStudentName = p.members[p.currentMemberIndex];
        } else {
          // 'any': reset playedInRound once everyone had a turn
          if (p.playedInRound.length >= p.members.length) {
            p.playedInRound = [];
          }
          const nextIdx = p.members.findIndex((_, i) => !p.playedInRound.includes(i));
          p.currentMemberIndex = nextIdx >= 0 ? nextIdx : 0;
          p.currentStudentName = p.members[p.currentMemberIndex];
        }
        return;
      }
    }

    p.questionStartedAt = now;
    if (this.state.config.timerMode === 'question') {
      p.questionDeadline = now + this.state.config.questionDuration * 1000;
    }
  }

  advanceParallelQuestion() {
    if (this.state.config.mode !== 'parallel' || this.state.status === 'lobby') return { ok: false };
    const total = this.state.deck?.questions?.length || 0;
    const now = Date.now();

    // Auto-timeout anyone who didn't answer the current question
    Object.values(this.state.participants).forEach((p) => {
      if (p.lastAnsweredParallelIdx < this.state.parallelIndex) {
        this.submitSwipe(p.id, 'TIMEOUT');
      }
    });

    if (this.state.parallelIndex + 1 >= total) {
      this.finishGame();
      return { ok: true, finished: true };
    }

    this.state.parallelIndex += 1;
    this.state.parallelRevealedAnswer = false;
    this.state.parallelDeadline = this.state.config.timerMode === 'question'
      ? now + this.state.config.questionDuration * 1000
      : null;

    Object.values(this.state.participants).forEach((p) => {
      p.finished = false;
      p.questionStartedAt = now;
      p.questionDeadline = this.state.parallelDeadline;
    });

    this.emit({ type: 'PARALLEL_NEXT', index: this.state.parallelIndex });
    return { ok: true, index: this.state.parallelIndex };
  }

  revealParallelAnswer() {
    this.state.parallelRevealedAnswer = true;
    this.emit({ type: 'PARALLEL_ANSWER_REVEALED' });
  }

  checkAllFinished() {
    if (this.state.status !== 'playing') return;
    if (this.state.config.mode === 'parallel') return; // host decides when to finish/advance
    const list = Object.values(this.state.participants).filter((p) => p.connected || p.completedCount > 0 || p.isSlot);
    if (list.length > 0 && list.every((p) => p.finished || (!p.connected && p.completedCount === 0 && !p.isSlot))) {
      const anyActive = list.some((p) => p.completedCount > 0);
      if (anyActive) this.finishGame();
    }
  }

  onTick() {
    if (this.state.status !== 'playing') return;
    const now = Date.now();

    if (this.state.config.timerMode === 'session' && this.state.sessionDeadline && now >= this.state.sessionDeadline) {
      this.finishGame();
      return;
    }

    if (this.state.config.timerMode === 'question') {
      if (this.state.config.mode === 'parallel') {
        if (this.state.parallelDeadline && now >= this.state.parallelDeadline) {
          this.state.parallelDeadline = null;
          Object.values(this.state.participants).forEach((p) => {
            if (p.lastAnsweredParallelIdx < this.state.parallelIndex) {
              this.submitSwipe(p.id, 'TIMEOUT');
            }
          });
          this.state.parallelRevealedAnswer = true;
          this.emit({ type: 'PARALLEL_TIMEUP' });
        }
      } else {
        Object.values(this.state.participants).forEach((p) => {
          if (!p.finished && !p.waitingForReady && p.questionDeadline && now >= p.questionDeadline) {
            this.submitSwipe(p.id, 'TIMEOUT');
          }
        });
      }
    }
  }

  finishGame() {
    if (this.state.status === 'finished' || this.state.status === 'revealed') return;
    this.state.status = 'finished';
    this.stopTicker();
    this.emit({ type: 'GAME_FINISHED' });
  }

  triggerReveal() {
    if (this.state.status === 'playing' || this.state.status === 'paused') {
      this.finishGame();
    }
    const ranked = this.getRankedStandings();
    this.state.status = 'revealed';
    this.state.projectorMode = 'reveal';
    this.state.revealOrder = ranked.map((r) => r.id);
    this.state.autoDownloadToken += 1;

    // Persist report snapshot
    const report = {
      id: `report-${Date.now()}`,
      timestamp: new Date().toISOString(),
      gameName: this.storage.getSettings().gameName,
      deckTitle: this.state.deck?.title || 'Untitled',
      mode: this.state.config.mode,
      standings: ranked,
      questionAnalytics: this.getQuestionAnalytics(),
      summaryCsv: this.buildSummaryCsv(),
      detailedCsv: this.buildDetailedCsv(),
    };
    this.storage.addHistory(report);
    this.state.reportId = report.id;

    this.emit({
      type: 'WINNERS_REVEALED',
      autoDownloadToken: this.state.autoDownloadToken,
      reportId: report.id,
    });
    return report;
  }

  resetToLobby() {
    this.stopTicker();
    this.state.status = 'lobby';
    this.state.projectorMode = 'lobby';
    this.state.startedAt = null;
    this.state.pausedAt = null;
    this.state.sessionDeadline = null;
    this.state.parallelIndex = 0;
    this.state.parallelDeadline = null;
    this.state.parallelRevealedAnswer = false;
    this.state.logs = [];
    this.state.revealOrder = [];
    this.syncLobbySlots();
    Object.values(this.state.participants).forEach((p) => {
      p.score = 0;
      p.stats = { correct: 0, wrong: 0, passed: 0, trashed: 0, timedOut: 0 };
      p.queue = [];
      p.completedCount = 0;
      p.finished = false;
      p.waitingForReady = false;
      p.turnAnsweredCount = 0;
      p.questionStartedAt = null;
      p.questionDeadline = null;
      p.lastAnsweredParallelIdx = -1;
      p.lastOutcome = null;
    });
    this.emit({ type: 'RESET_LOBBY' });
  }

  getRankedStandings() {
    return Object.values(this.state.participants)
      .map((p) => {
        const attempts = p.stats.correct + p.stats.wrong + p.stats.trashed + p.stats.timedOut;
        const accuracy = attempts > 0 ? Math.round((p.stats.correct / attempts) * 100) : 0;
        return {
          id: p.id,
          name: p.name,
          color: p.color,
          members: p.members,
          connected: p.connected,
          isSlot: p.isSlot,
          score: p.score,
          stats: { ...p.stats },
          accuracy,
          completedCount: p.completedCount,
          totalQuestions: this.state.deck?.questions?.length || 0,
          finished: p.finished,
          waitingForReady: p.waitingForReady,
          currentStudentName: p.currentStudentName,
        };
      })
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.stats.correct !== a.stats.correct) return b.stats.correct - a.stats.correct;
        return a.name.localeCompare(b.name);
      });
  }

  getQuestionAnalytics() {
    const questions = this.state.deck?.questions || [];
    return questions.map((q, idx) => {
      const qLogs = this.state.logs.filter((l) => l.questionIndex === idx + 1);
      return {
        index: idx + 1,
        text: q.text,
        answer: q.answer,
        correct: qLogs.filter((l) => l.outcome === 'CORRECT').length,
        wrong: qLogs.filter((l) => l.outcome === 'WRONG').length,
        passed: qLogs.filter((l) => l.outcome === 'PASSED').length,
        trashed: qLogs.filter((l) => l.outcome === 'TRASHED').length,
        timedOut: qLogs.filter((l) => l.outcome === 'TIMED_OUT').length,
      };
    });
  }

  buildSummaryCsv() {
    const header = ['Rank', 'Name', 'Members', 'Score', 'Correct', 'Wrong', 'Passed', 'Trashed', 'TimedOut', 'Accuracy%'];
    const rows = this.getRankedStandings().map((s, idx) => [
      idx + 1,
      s.name,
      s.members.join(' / '),
      s.score,
      s.stats.correct,
      s.stats.wrong,
      s.stats.passed,
      s.stats.trashed,
      s.stats.timedOut,
      s.accuracy,
    ]);
    return [header, ...rows].map((r) => r.map(escapeCsv).join(',')).join('\n');
  }

  buildDetailedCsv() {
    const header = [
      'Timestamp', 'Mode', 'Participant', 'Student', 'Question#', 'Question',
      'CorrectAnswer', 'SwipeAction', 'Outcome', 'IsRevisit', 'Points', 'TimeSec',
    ];
    const rows = this.state.logs.map((l) => [
      l.timestamp, l.mode, l.participant, l.student, l.questionIndex, l.questionText,
      l.correctAnswer, l.action, l.outcome, l.isRevisit ? 'Yes' : 'No', l.points, l.timeSec,
    ]);
    return [header, ...rows].map((r) => r.map(escapeCsv).join(',')).join('\n');
  }

  serializeParticipantForPlayer(p) {
    const mode = this.state.config.mode;
    const total = this.state.deck?.questions?.length || 0;
    let currentCard = null;
    let nextCardPreview = null;

    if (this.state.status === 'playing' || this.state.status === 'paused') {
      if (mode === 'parallel') {
        const q = this.state.deck?.questions?.[this.state.parallelIndex];
        if (q && p.lastAnsweredParallelIdx < this.state.parallelIndex) {
          currentCard = {
            index: this.state.parallelIndex + 1,
            text: q.text,
            rightPoints: q.rightPoints ?? this.state.config.rightPoints,
            wrongPoints: q.wrongPoints ?? this.state.config.wrongPoints,
            trashPoints: q.trashPoints ?? this.state.config.trashPoints,
            deferredOnce: true, // no swipe-up defer in host-led parallel mode
            canPass: false,
          };
        }
      } else if (p.queue.length > 0) {
        const c = p.queue[0];
        currentCard = {
          index: c.index,
          text: c.text,
          rightPoints: c.rightPoints,
          wrongPoints: c.wrongPoints,
          trashPoints: c.trashPoints,
          deferredOnce: c.deferredOnce,
          canPass: !c.deferredOnce,
        };
        if (p.queue.length > 1) {
          nextCardPreview = { index: p.queue[1].index };
        }
      }
    }

    return {
      id: p.id,
      name: p.name,
      color: p.color,
      members: p.members,
      score: p.score,
      stats: p.stats,
      completedCount: p.completedCount,
      totalQuestions: total,
      remainingCount: mode === 'parallel' ? Math.max(0, total - this.state.parallelIndex) : p.queue.length,
      finished: p.finished,
      waitingForReady: p.waitingForReady,
      currentStudentName: p.currentStudentName,
      playedMembers: p.playedInRound.map((i) => p.members[i]).filter(Boolean),
      questionDeadline: mode === 'parallel' ? this.state.parallelDeadline : p.questionDeadline,
      lastOutcome: p.lastOutcome,
      currentCard,
      nextCardPreview,
    };
  }

  getPublicSnapshot() {
    const mode = this.state.config.mode;
    const questions = this.state.deck?.questions || [];
    const currentParallelQ = questions[this.state.parallelIndex] || null;
    const activeEverybodyP = mode === 'everybody' ? this.state.participants['class-device'] : null;
    const activeEverybodyQ = activeEverybodyP && activeEverybodyP.queue?.[0] ? activeEverybodyP.queue[0] : null;

    return {
      now: Date.now(),
      status: this.state.status,
      projectorMode: this.state.projectorMode,
      roomLocked: this.state.roomLocked,
      settings: this.storage.getSettings(),
      config: { ...this.state.config },
      deckTitle: this.state.deck?.title || 'Untitled Deck',
      totalQuestions: questions.length,
      sessionDeadline: this.state.sessionDeadline,
      parallelIndex: this.state.parallelIndex,
      parallelDeadline: this.state.parallelDeadline,
      parallelRevealedAnswer: this.state.parallelRevealedAnswer,
      currentProjectedQuestion: mode === 'parallel'
        ? (currentParallelQ ? { index: this.state.parallelIndex + 1, text: currentParallelQ.text, answer: this.state.parallelRevealedAnswer ? currentParallelQ.answer : null } : null)
        : mode === 'everybody'
          ? (activeEverybodyQ ? { index: activeEverybodyQ.index, text: activeEverybodyQ.text, student: activeEverybodyP.currentStudentName } : null)
          : null,
      groups: this.state.groups,
      standings: this.getRankedStandings(),
      revealOrder: this.state.revealOrder,
      autoDownloadToken: this.state.autoDownloadToken,
      lastEvent: this.state.lastEvent,
    };
  }

  getHostSnapshot() {
    const base = this.getPublicSnapshot();
    const questions = this.state.deck?.questions || [];
    const currentQ = this.state.config.mode === 'parallel'
      ? questions[this.state.parallelIndex] || null
      : null;
    const nextQ = this.state.config.mode === 'parallel'
      ? questions[this.state.parallelIndex + 1] || null
      : null;
    return {
      ...base,
      deck: this.state.deck,
      currentQuestionFull: currentQ,
      nextQuestionFull: nextQ,
      questionAnalytics: this.getQuestionAnalytics(),
      reportId: this.state.reportId,
    };
  }

  getPlayerSnapshot(participantId) {
    const base = this.getPublicSnapshot();
    const p = participantId ? this.state.participants[participantId] : null;
    const hideScores = base.projectorMode === 'mystery';
    return {
      now: base.now,
      status: base.status,
      projectorMode: base.projectorMode,
      roomLocked: base.roomLocked,
      settings: base.settings,
      config: base.config,
      deckTitle: base.deckTitle,
      totalQuestions: base.totalQuestions,
      sessionDeadline: base.sessionDeadline,
      availableGroups: base.config.mode === 'group' ? base.standings.map((s) => ({
        id: s.id,
        name: s.name,
        color: s.color,
        members: s.members,
        connected: s.connected,
      })) : [],
      participant: p ? this.serializeParticipantForPlayer(p) : null,
      rank: (!hideScores && p) ? (base.standings.findIndex((s) => s.id === p.id) + 1) : null,
      lastEvent: base.lastEvent,
    };
  }
}

module.exports = { GameEngine, GROUP_COLORS };
