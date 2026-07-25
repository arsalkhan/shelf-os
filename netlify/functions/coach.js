// Netlify Function: /.netlify/functions/coach
// Set GEMINI_API_KEY in Netlify's env vars. Uses Gemini's free tier.
// https://ai.google.dev/gemini-api/docs
import { requireOwner } from './_auth.js';

const MODEL = 'gemini-2.5-flash';

export async function handler(event) {
  const authError = await requireOwner(event);
  if (authError) return authError;

  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return { statusCode: 500, body: JSON.stringify({ error: 'GEMINI_API_KEY not set in Netlify env vars' }) };
  }

  const { systemPrompt, messages } = JSON.parse(event.body || '{}');
  // messages: [{ role: 'user'|'model', text: '...' }, ...]

  const contents = (messages || []).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.text }],
  }));

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt || '' }] },
          contents,
        }),
      }
    );
    const data = await res.json();
    if (!res.ok) return { statusCode: res.status, body: JSON.stringify(data) };

    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
    return { statusCode: 200, body: JSON.stringify({ text }) };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
}
