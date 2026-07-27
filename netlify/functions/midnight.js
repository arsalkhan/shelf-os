export async function handler() {
  const siteUrl = process.env.URL || process.env.DEPLOY_PRIME_URL;
  if (!siteUrl || !process.env.SHELF_INTERNAL_SECRET) {
    return { statusCode: 503, body: 'Orchestrator environment is not configured' };
  }
  await fetch(`${siteUrl}/.netlify/functions/orchestrate-background`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-SHELF-Internal-Secret': process.env.SHELF_INTERNAL_SECRET,
    },
    body: JSON.stringify({}),
  });
  return { statusCode: 202, body: 'Daily orchestration dispatched' };
}
