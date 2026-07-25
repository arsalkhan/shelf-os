import { useState } from 'react';
import { IconLock, IconLogin2 } from '@tabler/icons-react';
import { useApp } from '../context/AppContext';

export default function LoginScreen() {
  const { login } = useApp();
  const [email, setEmail] = useState(import.meta.env.VITE_ALLOWED_USER_EMAIL || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    setError('');
    try {
      await login(email.trim(), password);
    } catch {
      setError('Sign-in failed. Check your email and password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-screen">
      <section className="login-card">
        <div className="login-mark" aria-hidden>
          <IconLock size={31} stroke={1.7} />
        </div>
        <p className="login-eyebrow">Private workspace</p>
        <h1>SHELF<span>OS</span></h1>
        <p className="login-copy">
          Sign in to access your tasks, journal, coaching context, and time data.
        </p>

        <form onSubmit={submit} className="login-form">
          <label>
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              required
            />
          </label>
          <label>
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
              autoFocus
            />
          </label>
          {error && <p className="login-error" role="alert">{error}</p>}
          <button type="submit" disabled={submitting}>
            <IconLogin2 size={21} stroke={1.9} />
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="login-footnote">New accounts are disabled.</p>
      </section>
    </main>
  );
}
