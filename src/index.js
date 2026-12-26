import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import './lib/posthog';
import './lib/gtag';

// Global error handler to suppress "Script error" messages from external sources
window.addEventListener('error', (event) => {
  // Suppress generic "Script error" messages that occur due to CORS
  // These are typically from external APIs or third-party scripts
  if (event.message === 'Script error.' || event.message === 'Script error') {
    event.preventDefault();
    return false;
  }
  // Allow other errors to be logged normally
  return true;
}, true);

// Handle unhandled promise rejections
window.addEventListener('unhandledrejection', (event) => {
  // Suppress CORS-related errors from external APIs
  if (event.reason?.message?.includes('CORS') || 
      event.reason?.message?.includes('Failed to fetch') ||
      event.reason?.message?.includes('NetworkError')) {
    event.preventDefault();
    return false;
  }
  return true;
});

// admin.vishalpanwar.in serves the private dashboard from this same build
// (localhost/?admin for development). It's a separate lazy chunk, so the
// portfolio never downloads it.
const isAdminHost =
  window.location.hostname.startsWith('admin.') ||
  (window.location.hostname === 'localhost' && new URLSearchParams(window.location.search).has('admin'));
const AdminApp = React.lazy(() => import('./admin/AdminApp'));

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      {isAdminHost ? (
        <React.Suspense fallback={null}>
          <AdminApp />
        </React.Suspense>
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </React.StrictMode>
);
