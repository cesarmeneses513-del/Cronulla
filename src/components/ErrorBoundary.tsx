import React from 'react';
import { isChunkError, reloadForNewVersion } from '../lib/lazyRetry';

// If something breaks while drawing the app, a message with a reload button instead of a blank
// page (what was already saved is in the database; nothing is lost by reloading).
interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('App crashed', error, info.componentStack);
    // A file of an older version that is gone: the new version fixes it.
    if (isChunkError(error)) reloadForNewVersion();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const lang = (() => {
      try {
        return localStorage.getItem('cronulla_lang') || 'es';
      } catch {
        return 'es';
      }
    })();
    const es = lang === 'es';
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: 'system-ui, sans-serif', background: '#f8fafc' }}>
        <div style={{ maxWidth: 380, textAlign: 'center', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 28, boxShadow: '0 10px 30px rgba(0,0,0,.08)' }}>
          <img src="/cpr-logo-circle.png" alt="" style={{ width: 56, height: 56, margin: '0 auto 12px' }} />
          <h1 style={{ fontSize: 17, margin: '0 0 6px', color: '#0f172a' }}>{es ? 'Algo salió mal' : 'Something went wrong'}</h1>
          <p style={{ fontSize: 13, color: '#475569', margin: '0 0 18px' }}>
            {es
              ? 'La app tuvo un problema al mostrarse. Lo que ya estaba guardado no se pierde: recarga para seguir.'
              : 'The app had a problem showing this. Nothing saved is lost: reload to carry on.'}
          </p>
          <button
            onClick={() => window.location.reload()}
            style={{ padding: '10px 18px', fontSize: 14, fontWeight: 600, color: '#fff', background: '#0f172a', border: 0, borderRadius: 10, cursor: 'pointer' }}
          >
            {es ? 'Recargar' : 'Reload'}
          </button>
          <p style={{ fontSize: 11, color: '#94a3b8', margin: '14px 0 0', wordBreak: 'break-word' }}>{String(error.message || error).slice(0, 160)}</p>
        </div>
      </div>
    );
  }
}
