/* ==========================================================================
   Swipe Live — Simple TXT & CSV Import / Export Helpers
   ========================================================================== */

const PALETTE = [
  '#C85A32', '#2563EB', '#15803D', '#C27803', '#BE123C',
  '#0F766E', '#E15B64', '#4353A3', '#5E7A2B', '#9A5B2A',
];

function parseSimpleQuestions(rawText, filename = '') {
  const isCsv = filename.toLowerCase().endsWith('.csv');
  const lines = rawText.replace(/\r/g, '').split('\n');
  const questions = [];

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) return;

    if (isCsv) {
      // Skip header row
      if (idx === 0 && /^question\s*,/i.test(trimmed)) return;
      const cols = parseCsvLine(trimmed);
      if (cols.length >= 2 && cols[0].trim()) {
        const ans = cols[1].trim().toUpperCase().startsWith('F') || cols[1].trim().toUpperCase() === 'N' ? 'F' : 'T';
        questions.push({
          id: `q-${Date.now()}-${idx}`,
          text: cols[0].trim(),
          answer: ans,
          rightPoints: cols[2] !== undefined && cols[2] !== '' ? Number(cols[2]) : null,
          wrongPoints: cols[3] !== undefined && cols[3] !== '' ? Number(cols[3]) : null,
          trashPoints: cols[4] !== undefined && cols[4] !== '' ? Number(cols[4]) : null,
        });
      }
      return;
    }

    // Simple TXT: "Question text = T" or "Question text = F +15 -5"
    const eqIdx = trimmed.lastIndexOf('=');
    if (eqIdx === -1) return;
    const text = trimmed.slice(0, eqIdx).trim();
    const right = trimmed.slice(eqIdx + 1).trim();
    if (!text || !right) return;
    const first = right.charAt(0).toUpperCase();
    const answer = (first === 'F' || first === 'N') ? 'F' : 'T';

    let rightPoints = null;
    let wrongPoints = null;
    const plusMatch = right.match(/\+(\d+)/);
    const minusMatch = right.match(/-(\d+)/);
    if (plusMatch) rightPoints = Number(plusMatch[1]);
    if (minusMatch) wrongPoints = -Number(minusMatch[1]);

    questions.push({
      id: `q-${Date.now()}-${idx}`,
      text,
      answer,
      rightPoints,
      wrongPoints,
      trashPoints: null,
    });
  });

  return questions;
}

function parseCsvLine(line) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' && line[i + 1] === '"') {
      cur += '"';
      i += 1;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur);
  return result;
}

function parsePlayersOrGroups(rawText) {
  const lines = rawText.replace(/\r/g, '').split('\n');
  const hasHeaders = lines.some((l) => l.trim().startsWith('#'));

  if (!hasHeaders) {
    const names = lines
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('//'));
    return { hasGroups: false, names, groups: [] };
  }

  const groups = [];
  let current = null;
  lines.forEach((line) => {
    const t = line.trim();
    if (!t || t.startsWith('//')) return;
    if (t.startsWith('#')) {
      const name = t.replace(/^#+\s*/, '').trim() || `Group ${groups.length + 1}`;
      current = {
        id: `g-${groups.length + 1}`,
        name,
        color: PALETTE[groups.length % PALETTE.length],
        members: [],
      };
      groups.push(current);
    } else {
      if (!current) {
        current = { id: 'g-1', name: 'Group 1', color: PALETTE[0], members: [] };
        groups.push(current);
      }
      current.members.push(t);
    }
  });

  return { hasGroups: true, names: [], groups: groups.slice(0, 10) };
}

function randomizeIntoGroups(names, count) {
  const n = Math.max(1, Math.min(10, Number(count) || 2));
  const pool = [...names].map((s) => s.trim()).filter(Boolean);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const groups = Array.from({ length: n }, (_, i) => ({
    id: `g-${i + 1}`,
    name: `Group ${i + 1}`,
    color: PALETTE[i % PALETTE.length],
    members: [],
  }));
  pool.forEach((student, idx) => {
    groups[idx % n].members.push(student);
  });
  return groups;
}

function exportDeckToTxt(deck) {
  const lines = [
    `// ${deck.title || 'Swipe Deck'}`,
    `// Format: Question = T (or F)`,
    '',
  ];
  (deck.questions || []).forEach((q) => {
    let extra = '';
    if (q.rightPoints !== null && q.rightPoints !== undefined) extra += ` +${q.rightPoints}`;
    if (q.wrongPoints !== null && q.wrongPoints !== undefined) extra += ` -${Math.abs(q.wrongPoints)}`;
    lines.push(`${q.text} = ${q.answer}${extra}`);
  });
  return lines.join('\n');
}

function exportGroupsToTxt(groups) {
  const lines = ['// Swipe Live Players & Groups', ''];
  (groups || []).forEach((g) => {
    lines.push(`# ${g.name}`);
    (g.members || []).forEach((m) => lines.push(m));
    lines.push('');
  });
  return lines.join('\n');
}

function triggerDownload(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

window.SwipeTemplates = {
  PALETTE,
  parseSimpleQuestions,
  parsePlayersOrGroups,
  randomizeIntoGroups,
  exportDeckToTxt,
  exportGroupsToTxt,
  triggerDownload,
};
