import crypto from 'node:crypto';
import type { FireStation, Incident, NotificationLog } from '../types/pfr.ts';
import { db } from './db.ts';

export type BroadcastFn = (event: string, payload: unknown) => void;

function buildEmergencyMessage(incident: Incident): string {
  return [
    'URGENT FIRE EMERGENCY',
    `Incident ID: ${incident.incident_id}`,
    `Location: ${incident.address} (${incident.city}, ${incident.province})`,
    `Coordinates: ${incident.latitude.toFixed(5)}, ${incident.longitude.toFixed(5)}`,
    `Severity: ${incident.severity}`,
    `Type: ${incident.incident_type}`,
    `Reported At: ${incident.created_at}`,
    'Action Required: Review and acknowledge this emergency.',
  ].join(' | ');
}

export async function dispatchIncidentNotifications(
  incident: Incident,
  nearestStations: FireStation[],
  broadcast: BroadcastFn
): Promise<NotificationLog[]> {
  const created: NotificationLog[] = [];
  const message = buildEmergencyMessage(incident);
  const now = new Date().toISOString();

  const targets = nearestStations.length > 0
    ? nearestStations.slice(0, 2).map((s) => ({ id: s.station_id, label: s.station_name }))
    : [{ id: 'CENTRAL-DISPATCH', label: 'National Central Dispatch Team' }];

  const channels: Array<'WEB_DASHBOARD' | 'FCM_PUSH' | 'SMS_GATEWAY' | 'EMAIL' | 'AGENCY_WEBHOOK'> = [
    'WEB_DASHBOARD',
    'FCM_PUSH',
    'SMS_GATEWAY',
    'EMAIL',
  ];

  if (process.env.AGENCY_DISPATCH_WEBHOOK_URL) {
    channels.push('AGENCY_WEBHOOK');
  }

  const insertStmt = db.prepare(
    'INSERT INTO notifications (notification_id, incident_id, recipient_id, recipient_label, channel, message, delivery_status, attempts, sent_at, is_simulated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );

  for (const target of targets) {
    for (const channel of channels) {
      const notificationId = `NTF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      let deliveryStatus: NotificationLog['delivery_status'] = 'SIMULATED_SANDBOX';
      let isSimulated = true;

      if (channel === 'WEB_DASHBOARD') {
        deliveryStatus = 'DELIVERED';
        isSimulated = false;
      } else if (channel === 'SMS_GATEWAY' && process.env.SMS_GATEWAY_WEBHOOK_URL) {
        try {
          const resp = await fetch(process.env.SMS_GATEWAY_WEBHOOK_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(process.env.SMS_GATEWAY_API_KEY
                ? { Authorization: `Bearer ${process.env.SMS_GATEWAY_API_KEY}` }
                : {}),
            },
            body: JSON.stringify({ to: target.id, message, incident_id: incident.incident_id }),
          });
          deliveryStatus = resp.ok ? 'SENT' : 'FAILED';
          isSimulated = false;
        } catch {
          deliveryStatus = 'FAILED';
          isSimulated = false;
        }
      } else if (channel === 'AGENCY_WEBHOOK' && process.env.AGENCY_DISPATCH_WEBHOOK_URL) {
        try {
          const resp = await fetch(process.env.AGENCY_DISPATCH_WEBHOOK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ incident, target_station_id: target.id }),
          });
          deliveryStatus = resp.ok ? 'DELIVERED' : 'FAILED';
          isSimulated = false;
        } catch {
          deliveryStatus = 'FAILED';
          isSimulated = false;
        }
      }

      insertStmt.run(
        notificationId,
        incident.incident_id,
        target.id,
        target.label,
        channel,
        message,
        deliveryStatus,
        1,
        now,
        isSimulated ? 1 : 0
      );

      const log: NotificationLog = {
        notification_id: notificationId,
        incident_id: incident.incident_id,
        recipient_id: target.id,
        recipient_label: target.label,
        channel,
        message,
        delivery_status: deliveryStatus,
        attempts: 1,
        sent_at: now,
        is_simulated: isSimulated,
      };
      created.push(log);
      broadcast('notification:new', log);
    }
  }

  return created;
}

export function retryNotification(notificationId: string): NotificationLog | null {
  const existing = db
    .prepare('SELECT * FROM notifications WHERE notification_id = ?')
    .get(notificationId) as Record<string, unknown> | undefined;
  if (!existing) return null;

  const attempts = Number(existing.attempts || 1) + 1;
  const now = new Date().toISOString();
  const nextStatus = existing.channel === 'WEB_DASHBOARD' ? 'DELIVERED' : existing.is_simulated ? 'SIMULATED_SANDBOX' : 'SENT';

  db.prepare('UPDATE notifications SET attempts = ?, sent_at = ?, delivery_status = ? WHERE notification_id = ?').run(
    attempts,
    now,
    nextStatus,
    notificationId
  );

  return {
    notification_id: String(existing.notification_id),
    incident_id: String(existing.incident_id),
    recipient_id: String(existing.recipient_id),
    recipient_label: String(existing.recipient_label),
    channel: existing.channel as NotificationLog['channel'],
    message: String(existing.message),
    delivery_status: nextStatus,
    attempts,
    sent_at: now,
    is_simulated: Boolean(existing.is_simulated),
  };
}
