const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');
const { createStorage } = require('./storage');
const { GameEngine, GROUP_COLORS } = require('./gameEngine');
const { getConnectionInfo } = require('./network');

async function startServer({ port = 3000, dataDir = null, autoPort = false } = {}) {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const storage = createStorage(dataDir);
  let activePort = port;
  let connectionInfo = await getConnectionInfo(activePort);

  const clients = new Set();

  function broadcastState() {
    for (const client of clients) {
      if (client.readyState !== 1) continue;
      if (client.role === 'host') {
        client.send(JSON.stringify({ type: 'STATE', payload: engine.getHostSnapshot() }));
      } else if (client.role === 'projector') {
        client.send(JSON.stringify({ type: 'STATE', payload: engine.getPublicSnapshot() }));
      } else if (client.role === 'player') {
        client.send(JSON.stringify({ type: 'STATE', payload: engine.getPlayerSnapshot(client.participantId) }));
      }
    }
  }

  const engine = new GameEngine(storage, () => {
    broadcastState();
  });

  app.use(express.json({ limit: '5mb' }));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use('/templates', express.static(path.join(__dirname, '..', 'templates')));

  // Connection & Network info
  app.get('/api/network', async (_req, res) => {
    connectionInfo = await getConnectionInfo(activePort);
    res.json(connectionInfo);
  });

  app.get('/api/colors', (_req, res) => {
    res.json({ colors: GROUP_COLORS });
  });

  // Settings
  app.get('/api/settings', (_req, res) => res.json(storage.getSettings()));
  app.put('/api/settings', (req, res) => {
    const updated = storage.updateSettings(req.body || {});
    engine.emit({ type: 'SETTINGS_UPDATED' });
    res.json(updated);
  });

  // Decks CRUD
  app.get('/api/decks', (_req, res) => res.json(storage.listDecks()));
  app.post('/api/decks', (req, res) => {
    const saved = storage.saveDeck(req.body || {});
    if (!engine.state.deck || engine.state.deck.id === saved.id) {
      engine.setDeck(saved);
    }
    res.json(saved);
  });
  app.delete('/api/decks/:id', (req, res) => {
    storage.deleteDeck(req.params.id);
    const remaining = storage.listDecks();
    if (engine.state.deck && engine.state.deck.id === req.params.id) {
      engine.setDeck(remaining[0] || null);
    }
    res.json({ ok: true });
  });

  // Rosters CRUD
  app.get('/api/rosters', (_req, res) => res.json(storage.listRosters()));
  app.post('/api/rosters', (req, res) => {
    const saved = storage.saveRoster(req.body || {});
    engine.applyRoster(saved);
    engine.emit({ type: 'ROSTER_UPDATED' });
    res.json(saved);
  });
  app.delete('/api/rosters/:id', (req, res) => {
    storage.deleteRoster(req.params.id);
    res.json({ ok: true });
  });

  // History & Exports
  app.get('/api/history', (_req, res) => res.json(storage.listHistory()));
  app.delete('/api/history/:id', (req, res) => {
    storage.deleteHistory(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/export/summary.csv', (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="swipe-summary-${Date.now()}.csv"`);
    res.send(engine.buildSummaryCsv());
  });

  app.get('/api/export/detailed.csv', (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="swipe-detailed-${Date.now()}.csv"`);
    res.send(engine.buildDetailedCsv());
  });

  app.get('/api/state/host', (_req, res) => res.json(engine.getHostSnapshot()));
  app.get('/api/state/projector', (_req, res) => res.json(engine.getPublicSnapshot()));

  // WebSocket handling
  wss.on('connection', (ws) => {
    ws.role = 'unknown';
    ws.participantId = null;
    clients.add(ws);

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch (_) {
        return;
      }

      const send = (obj) => {
        if (ws.readyState === 1) ws.send(JSON.stringify(obj));
      };

      switch (msg.type) {
        case 'REGISTER': {
          ws.role = msg.role || 'player';
          if (msg.participantId) ws.participantId = msg.participantId;
          if (ws.role === 'host') {
            send({ type: 'STATE', payload: engine.getHostSnapshot() });
          } else if (ws.role === 'projector') {
            send({ type: 'STATE', payload: engine.getPublicSnapshot() });
          } else {
            send({ type: 'STATE', payload: engine.getPlayerSnapshot(ws.participantId) });
          }
          break;
        }

        case 'JOIN': {
          ws.role = 'player';
          const result = engine.joinParticipant({
            name: msg.name,
            groupId: msg.groupId,
            reconnectId: msg.reconnectId,
          });
          if (result.ok) {
            ws.participantId = result.participantId;
            send({ type: 'JOINED', participantId: result.participantId });
            send({ type: 'STATE', payload: engine.getPlayerSnapshot(ws.participantId) });
          } else {
            send({ type: 'ERROR', error: result.error });
          }
          break;
        }

        case 'READY': {
          if (ws.participantId) {
            engine.confirmReady(ws.participantId, msg.studentName || null);
          }
          break;
        }

        case 'SWIPE': {
          if (ws.participantId) {
            const res = engine.submitSwipe(ws.participantId, msg.direction);
            send({ type: 'SWIPE_ACK', payload: res });
          }
          break;
        }

        // Host commands
        case 'HOST_SELECT_DECK': {
          const deck = storage.listDecks().find((d) => d.id === msg.deckId);
          if (deck) engine.setDeck(deck);
          break;
        }

        case 'HOST_SELECT_ROSTER': {
          const roster = storage.listRosters().find((r) => r.id === msg.rosterId);
          if (roster) {
            engine.applyRoster(roster);
            engine.emit({ type: 'ROSTER_UPDATED' });
          }
          break;
        }

        case 'HOST_UPDATE_GROUPS': {
          engine.applyRoster({ groups: msg.groups || [] });
          engine.emit({ type: 'ROSTER_UPDATED' });
          break;
        }

        case 'HOST_UPDATE_CONFIG': {
          engine.updateConfig(msg.config || {});
          break;
        }

        case 'HOST_LOCK_ROOM': {
          engine.setRoomLocked(msg.locked);
          break;
        }

        case 'HOST_PROJECTOR_MODE': {
          engine.setProjectorMode(msg.mode);
          break;
        }

        case 'HOST_START_GAME': {
          const res = engine.startGame();
          if (!res.ok) send({ type: 'ERROR', error: res.error });
          break;
        }

        case 'HOST_PAUSE': {
          engine.pauseGame();
          break;
        }

        case 'HOST_RESUME': {
          engine.resumeGame();
          break;
        }

        case 'HOST_NEXT_QUESTION': {
          engine.advanceParallelQuestion();
          break;
        }

        case 'HOST_REVEAL_ANSWER': {
          engine.revealParallelAnswer();
          break;
        }

        case 'HOST_REVEAL_WINNERS': {
          const report = engine.triggerReveal();
          send({
            type: 'AUTO_EXPORT_CSV',
            summaryCsv: report.summaryCsv,
            detailedCsv: report.detailedCsv,
            deckTitle: report.deckTitle,
          });
          break;
        }

        case 'HOST_RESET': {
          engine.resetToLobby();
          break;
        }

        case 'HOST_KICK': {
          const targetId = msg.participantId;
          engine.kickParticipant(targetId);
          for (const c of clients) {
            if (c.participantId === targetId) {
              c.participantId = null;
              if (c.readyState === 1) c.send(JSON.stringify({ type: 'KICKED' }));
            }
          }
          break;
        }

        case 'HOST_RENAME': {
          engine.renameParticipant(msg.participantId, msg.name);
          break;
        }

        case 'HOST_UPDATE_SETTINGS': {
          storage.updateSettings(msg.settings || {});
          engine.emit({ type: 'SETTINGS_UPDATED' });
          break;
        }

        case 'HOST_SFX': {
          for (const c of clients) {
            if (c.readyState === 1 && (c.role === 'projector' || c.role === 'host')) {
              c.send(JSON.stringify({ type: 'PLAY_SFX', sfx: msg.sfx }));
            }
          }
          break;
        }

        default:
          break;
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      if (ws.role === 'player' && ws.participantId) {
        engine.disconnectSocket(ws.participantId);
      }
    });
  });

  async function listenOnPort(p) {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListen);
        reject(err);
      };
      const onListen = () => {
        server.off('error', onError);
        resolve(server.address().port);
      };
      server.once('error', onError);
      server.once('listening', onListen);
      server.listen(p, '0.0.0.0');
    });
  }

  let tryPort = port;
  let bound = false;
  for (let attempt = 0; attempt < (autoPort ? 10 : 1); attempt += 1) {
    try {
      activePort = await listenOnPort(tryPort);
      bound = true;
      break;
    } catch (err) {
      if (err.code === 'EADDRINUSE' && autoPort) {
        tryPort += 1;
      } else {
        throw err;
      }
    }
  }
  if (!bound) throw new Error('Could not bind to an available port.');

  connectionInfo = await getConnectionInfo(activePort);
  console.log(`\n  Swipe Live server running!`);
  console.log(`  Host Console:    http://localhost:${activePort}/host.html`);
  console.log(`  Projector View:  http://localhost:${activePort}/projector.html`);
  console.log(`  Players Join:    ${connectionInfo.primaryUrl}\n`);

  return { server, engine, storage, port: activePort, ...connectionInfo };
}

if (require.main === module) {
  startServer({ port: Number(process.env.PORT) || 3000, autoPort: true });
}

module.exports = { startServer };
