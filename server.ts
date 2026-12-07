import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { writeAuditLog } from './src/server/auth.ts';
import { db, initDatabase } from './src/server/db.ts';
import { dispatchIncidentNotifications } from './src/server/notifications.ts';
import { getIncidentWithDispatch, registerApiRoutes } from './src/server/routes.ts';

const PORT = Number(process.env.PORT || 3000);

initDatabase();

const app = express();
app.use(express.json({ limit: '8mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const pathname = new URL(request.url || '/', 'http://localhost').pathname;
  if (pathname === '/ws') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  }
});

function broadcast(event: string, payload: unknown): void {
  const frame = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(frame);
    }
  }
}

wss.on('connection', (socket) => {
  socket.send(
    JSON.stringify({
      event: 'connection:ready',
      payload: { connected: true, server_time: new Date().toISOString() },
    })
  );
});

registerApiRoutes(app, broadcast, () => wss.clients.size);

// Configurable automatic SLA escalation monitor (escalates unacknowledged alerts past threshold)
const escalationCheckInterval = setInterval(async () => {
  try {
    const cfg = db
      .prepare("SELECT value FROM system_config WHERE key = 'escalation_threshold_seconds'")
      .get() as { value: string } | undefined;
    const thresholdSec = Math.max(30, Number(cfg?.value || 120));
    const cutoffIso = new Date(Date.now() - thresholdSec * 1000).toISOString();

    const overdueRows = db
      .prepare(
        "SELECT incident_id FROM incidents WHERE incident_status = 'ALERT RECEIVED' AND escalated = 0 AND is_demo = 0 AND created_at <= ?"
      )
      .all(cutoffIso) as Array<{ incident_id: string }>;

    for (const r of overdueRows) {
      const now = new Date().toISOString();
      db.prepare('UPDATE incidents SET escalated = 1, escalated_at = ?, updated_at = ? WHERE incident_id = ?').run(
        now,
        now,
        r.incident_id
      );
      const inc = getIncidentWithDispatch(r.incident_id, true);
      if (inc) {
        await dispatchIncidentNotifications(inc, [], broadcast);
        writeAuditLog(
          'SYSTEM_SLA_MONITOR',
          'system',
          'AUTO_ESCALATION_TRIGGERED',
          r.incident_id,
          `No station acknowledged within ${thresholdSec}s; escalated to central dispatch.`
        );
        broadcast('escalation:triggered', getIncidentWithDispatch(r.incident_id, false));
      }
    }
  } catch (err) {
    console.error('Escalation monitor cycle error:', err);
  }
}, 15000);
escalationCheckInterval.unref();

async function attachFrontend() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server, path: '/__vite_hmr' },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server, path: '/__vite_hmr' },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Pakistan Fire Rescue server running on http://0.0.0.0:${PORT}`);
  });
}

attachFrontend();
