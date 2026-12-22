const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_SETTINGS = {
  gameName: 'Swipe',
  theme: 'light',
  accent: 'terracotta',
  soundMuted: false,
};

const SEED_DECKS = [
  {
    id: 'deck-science-starter',
    title: 'Everyday Science Myths',
    subject: 'Science',
    updatedAt: new Date().toISOString(),
    questions: [
      { id: 'q1', text: 'Water boils at 100°C at standard sea-level pressure.', answer: 'T', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'q2', text: 'The Great Wall of China is easily visible from Mars without a telescope.', answer: 'F', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'q3', text: 'Sound travels faster through water than through air.', answer: 'T', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'q4', text: 'Bats are completely blind and cannot see at all.', answer: 'F', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'q5', text: 'Lightning can strike the exact same place more than once.', answer: 'T', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'q6', text: 'Penguins naturally live wild in the Arctic Circle.', answer: 'F', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'q7', text: 'A triangle’s interior angles always add up to 180 degrees on a flat plane.', answer: 'T', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'q8', text: 'Goldfish only have a three-second memory.', answer: 'F', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
    ],
  },
  {
    id: 'deck-digital-lit',
    title: 'Digital Literacy Quick Check',
    subject: 'Tech',
    updatedAt: new Date().toISOString(),
    questions: [
      { id: 'd1', text: 'A strong password should mix unrelated words, numbers, or symbols.', answer: 'T', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'd2', text: 'Private/Incognito mode makes you completely invisible to your school Wi-Fi.', answer: 'F', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'd3', text: 'Turning on two-factor authentication adds protection even if a password leaks.', answer: 'T', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'd4', text: 'Every photo found on Google Images is automatically free to republish.', answer: 'F', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'd5', text: 'Local Wi-Fi hotspots can connect classroom devices without mobile internet.', answer: 'T', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
      { id: 'd6', text: 'Clicking a suspicious link is safe as long as you close the tab within 5 seconds.', answer: 'F', rightPoints: 10, wrongPoints: -5, trashPoints: 0 },
    ],
  },
];

const SEED_ROSTERS = [
  {
    id: 'roster-demo-teams',
    title: 'Sample Class (3 Teams)',
    updatedAt: new Date().toISOString(),
    groups: [
      { id: 'g1', name: 'Team Red', color: '#C85A32', members: ['Ana', 'Ben', 'Carla', 'Diego'] },
      { id: 'g2', name: 'Team Blue', color: '#2563EB', members: ['Elena', 'Felix', 'Grace', 'Hana'] },
      { id: 'g3', name: 'Team Green', color: '#15803D', members: ['Ivan', 'Julia', 'Ken', 'Lina'] },
    ],
  },
];

function createStorage(dataDir) {
  const dir = dataDir || path.join(__dirname, '..', 'data');
  const filePath = path.join(dir, 'store.json');

  function ensureLoaded() {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(filePath)) {
      const seed = {
        settings: { ...DEFAULT_SETTINGS },
        decks: SEED_DECKS,
        rosters: SEED_ROSTERS,
        history: [],
      };
      fs.writeFileSync(filePath, JSON.stringify(seed, null, 2), 'utf-8');
      return seed;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      return {
        settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
        decks: Array.isArray(raw.decks) ? raw.decks : SEED_DECKS,
        rosters: Array.isArray(raw.rosters) ? raw.rosters : SEED_ROSTERS,
        history: Array.isArray(raw.history) ? raw.history : [],
      };
    } catch (_) {
      return {
        settings: { ...DEFAULT_SETTINGS },
        decks: SEED_DECKS,
        rosters: SEED_ROSTERS,
        history: [],
      };
    }
  }

  let data = ensureLoaded();

  function persist() {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  return {
    getAll() {
      return data;
    },
    getSettings() {
      return data.settings;
    },
    updateSettings(partial) {
      data.settings = { ...data.settings, ...partial };
      persist();
      return data.settings;
    },
    listDecks() {
      return data.decks;
    },
    saveDeck(deck) {
      const now = new Date().toISOString();
      const normalized = {
        id: deck.id || `deck-${crypto.randomUUID().slice(0, 8)}`,
        title: String(deck.title || 'Untitled Deck').trim(),
        subject: String(deck.subject || 'General').trim(),
        updatedAt: now,
        questions: (deck.questions || []).map((q, idx) => ({
          id: q.id || `q-${idx + 1}-${crypto.randomUUID().slice(0, 4)}`,
          text: String(q.text || '').trim(),
          answer: String(q.answer || 'T').toUpperCase().startsWith('F') ? 'F' : 'T',
          rightPoints: Number.isFinite(Number(q.rightPoints)) ? Number(q.rightPoints) : null,
          wrongPoints: Number.isFinite(Number(q.wrongPoints)) ? Number(q.wrongPoints) : null,
          trashPoints: Number.isFinite(Number(q.trashPoints)) ? Number(q.trashPoints) : null,
        })).filter((q) => q.text.length > 0),
      };
      const idx = data.decks.findIndex((d) => d.id === normalized.id);
      if (idx >= 0) data.decks[idx] = normalized;
      else data.decks.unshift(normalized);
      persist();
      return normalized;
    },
    deleteDeck(id) {
      data.decks = data.decks.filter((d) => d.id !== id);
      persist();
      return true;
    },
    listRosters() {
      return data.rosters;
    },
    saveRoster(roster) {
      const now = new Date().toISOString();
      const normalized = {
        id: roster.id || `roster-${crypto.randomUUID().slice(0, 8)}`,
        title: String(roster.title || 'Untitled Class').trim(),
        updatedAt: now,
        groups: (roster.groups || []).slice(0, 10).map((g, idx) => ({
          id: g.id || `g-${idx + 1}`,
          name: String(g.name || `Group ${idx + 1}`).trim(),
          color: g.color || '#C85A32',
          members: (g.members || []).map((m) => String(m).trim()).filter(Boolean),
        })),
      };
      const idx = data.rosters.findIndex((r) => r.id === normalized.id);
      if (idx >= 0) data.rosters[idx] = normalized;
      else data.rosters.unshift(normalized);
      persist();
      return normalized;
    },
    deleteRoster(id) {
      data.rosters = data.rosters.filter((r) => r.id !== id);
      persist();
      return true;
    },
    listHistory() {
      return data.history;
    },
    addHistory(entry) {
      data.history.unshift(entry);
      if (data.history.length > 40) data.history = data.history.slice(0, 40);
      persist();
      return entry;
    },
    deleteHistory(id) {
      data.history = data.history.filter((h) => h.id !== id);
      persist();
      return true;
    },
  };
}

module.exports = { createStorage, DEFAULT_SETTINGS };
