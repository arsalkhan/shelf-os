export const EVIDENCE_SCHEMA_VERSION = 2;
export const BRIEF_SCHEMA_VERSION = 2;
export const SESSION_SCHEMA_VERSION = 5;
export const MAX_EVIDENCE_ITEMS = 40;
export const MAX_EVIDENCE_BYTES = 700_000;

export function asText(value, max = 500) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function asStringArray(value, max = 12) {
  return (Array.isArray(value) ? value : [])
    .map((item) => asText(item, 240))
    .filter(Boolean)
    .slice(0, max);
}

export function normalizeQuestion(value, fallback = null) {
  if (typeof value === 'string') {
    const question = asText(value, 500);
    return question ? {
      question,
      evidenceRefs: [],
      potentialImpact: '',
      goalId: null,
    } : fallback;
  }
  const question = asText(value?.question || value?.nextQuestion, 500);
  if (!question) return fallback;
  return {
    question,
    evidenceRefs: asStringArray(value?.evidenceRefs || (value?.evidenceRef ? [value.evidenceRef] : []), 6),
    potentialImpact: asText(value?.potentialImpact, 500),
    goalId: asText(value?.goalId || value?.goalLink, 120) || null,
  };
}

export function evidenceIds(registry = []) {
  return new Set((Array.isArray(registry) ? registry : []).map((item) => item?.id).filter(Boolean));
}

export function validEvidenceRefs(refs, registry = []) {
  const allowed = evidenceIds(registry);
  return asStringArray(refs, 6).filter((id) => allowed.has(id));
}

export function validateQuestion(value, registry = []) {
  const question = normalizeQuestion(value);
  if (!question) return null;
  const refs = validEvidenceRefs(question.evidenceRefs, registry);
  if (!refs.length) return null;
  return { ...question, evidenceRefs: refs };
}

export function validateMemoryCandidate(value, defaults = {}) {
  const allowedTypes = new Set([
    'value', 'preference', 'concern', 'aspiration', 'belief', 'relationship',
    'habit', 'goal', 'event', 'pattern',
  ]);
  const type = allowedTypes.has(value?.type) ? value.type : 'event';
  const content = asText(value?.content, 700);
  if (!content) return null;
  return {
    schemaVersion: 1,
    type,
    content,
    confidence: Math.max(0, Math.min(1, Number(value?.confidence) || 0)),
    sourceType: asText(value?.sourceType || defaults.sourceType, 40),
    sourceId: asText(value?.sourceId || defaults.sourceId, 160),
    sourceDate: asText(value?.sourceDate || defaults.sourceDate, 10),
    evidenceRefs: asStringArray(value?.evidenceRefs || defaults.evidenceRefs, 8),
    status: 'pending',
  };
}

export function assertCompactDocument(value, maxBytes = MAX_EVIDENCE_BYTES) {
  const bytes = new TextEncoder().encode(JSON.stringify(value)).byteLength;
  if (bytes > maxBytes) throw new Error(`Evidence document exceeds ${maxBytes} bytes`);
  return bytes;
}

