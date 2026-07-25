import { createRemoteJWKSet, jwtVerify } from 'jose';

const FIREBASE_CERTS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

export async function requireOwner(event) {
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID;
  const ownerUid = process.env.ALLOWED_USER_UID;
  if (!projectId || !ownerUid) {
    return {
      statusCode: 503,
      body: JSON.stringify({ error: 'Authentication is not configured' }),
    };
  }

  const authorization = event.headers?.authorization || event.headers?.Authorization || '';
  const [scheme, token] = authorization.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return {
      statusCode: 401,
      body: JSON.stringify({ error: 'Sign in required' }),
    };
  }

  try {
    const { payload } = await jwtVerify(token, FIREBASE_CERTS, {
      algorithms: ['RS256'],
      audience: projectId,
      issuer: `https://securetoken.google.com/${projectId}`,
    });
    if (!payload.sub || payload.sub !== ownerUid) {
      return {
        statusCode: 403,
        body: JSON.stringify({ error: 'Access denied' }),
      };
    }
    return null;
  } catch {
    return {
      statusCode: 401,
      body: JSON.stringify({ error: 'Invalid or expired session' }),
    };
  }
}
