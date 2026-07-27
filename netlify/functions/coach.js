// Netlify Function: /.netlify/functions/coach
// Set GEMINI_API_KEY in Netlify's env vars. Uses Gemini's free tier.
// https://ai.google.dev/gemini-api/docs
import { requireOwner } from './_auth.js';

const MODELS = ['gemini-3.5-flash', 'gemini-2.5-flash'];
// A newly introduced model can return 400 when a generation option is not
// supported yet. Let the stable fallback model handle that request instead of
// forcing the client into its deterministic coaching fallback.
const RETRYABLE_MODEL_STATUSES = new Set([400, 404, 429, 500, 502, 503, 504]);

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;

  const key = process.env.SHELF_GEMINI_API_KEY || process.env.GEMINI_API_KEY;
  if (!key) {
    return { statusCode: 500, body: JSON.stringify({ error: 'GEMINI_API_KEY not set in Netlify env vars' }) };
  }

  const { systemPrompt, messages, maxOutputTokens } = JSON.parse(event.body || '{}');
  // messages: [{ role: 'user'|'model', text: '...' }, ...]

  const recentMessages = (messages || []).slice(-8);
  const firstUserIndex = recentMessages.findIndex((message) => message.role === 'user');
  const conversationalMessages = firstUserIndex >= 0 ? recentMessages.slice(firstUserIndex) : [];
  const contents = conversationalMessages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.text || '').slice(0, 2000) }],
  }));

  try {
    const requestBody = JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt || '' }] },
      contents,
      generationConfig: {
        maxOutputTokens: Math.max(100, Math.min(Number(maxOutputTokens) || 500, 1600)),
        temperature: 0.6,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });

    let res;
    let data;
    for (const [index, model] of MODELS.entries()) {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: requestBody,
        }
      );
      data = await res.json();
      const hasFallback = index < MODELS.length - 1;
      if (!hasFallback || !RETRYABLE_MODEL_STATUSES.has(res.status)) break;
    }

    if (!res.ok) {
      return {
        statusCode: res.status,
        body: JSON.stringify({
          error: data?.error?.message || 'Gemini request failed',
          code: data?.error?.status || 'GEMINI_ERROR',
        }),
      };
    }

    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
    return { statusCode: 200, body: JSON.stringify({ text }) };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
}
