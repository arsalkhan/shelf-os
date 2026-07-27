import crypto from 'node:crypto';

export const KARACHI_TIME_ZONE = 'Asia/Karachi';
export const AGENT_SCHEMA_VERSION = 1;

export function karachiDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: KARACHI_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function shiftDate(dateKey, days) {
  const date = new Date(`${dateKey}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function dayBounds(dateKey) {
  return {
    start: new Date(`${dateKey}T00:00:00+05:00`).toISOString(),
    end: new Date(`${shiftDate(dateKey, 1)}T00:00:00+05:00`).toISOString(),
  };
}

export function stableId(...parts) {
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 24);
}

export function envelope(agent, runId, observedPeriod, evidenceIds, payload = {}) {
  return {
    schemaVersion: AGENT_SCHEMA_VERSION,
    runId,
    agent,
    observedPeriod,
    evidenceIds,
    confidence: payload.confidence ?? 0,
    findings: payload.findings || [],
    metrics: payload.metrics || {},
    recommendations: payload.recommendations || [],
    proposedActions: payload.proposedActions || [],
    generatedAt: new Date().toISOString(),
    promptVersion: payload.promptVersion || 'deterministic-v1',
  };
}

export function parseJson(text, fallback) {
  try {
    const clean = String(text || '').replace(/```(?:json)?|```/gi, '').trim();
    return JSON.parse(clean.slice(clean.indexOf('{'), clean.lastIndexOf('}') + 1));
  } catch {
    return fallback;
  }
}

export function compact(value, max = 14000) {
  const text = JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
