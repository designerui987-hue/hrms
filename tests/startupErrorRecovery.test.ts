import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { RootErrorBoundary } from '../src/components/RootErrorBoundary';
import { initializeAuthSubscription } from '../src/context/AuthContext';
import { assertSafeEnvironmentTarget } from '../src/lib/supabase';
import { classifyStartupError, formatAuthError } from '../src/services/authService';

const mainSource = readFileSync(resolve(process.cwd(), 'src/main.tsx'), 'utf8');
const appSource = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
const rootBoundarySource = readFileSync(
  resolve(process.cwd(), 'src/components/RootErrorBoundary.tsx'),
  'utf8'
);

test('RootErrorBoundary wraps AuthProvider and App in main.tsx and has zero Auth/Supabase dependencies', () => {
  assert.match(mainSource, /<RootErrorBoundary>\s*<AuthProvider>\s*<App \/>\s*<\/AuthProvider>\s*<\/RootErrorBoundary>/);
  assert.equal(rootBoundarySource.includes('AuthContext'), false);
  assert.equal(rootBoundarySource.includes('supabase'), false);
  assert.deepEqual(RootErrorBoundary.getDerivedStateFromError(new Error('Render crash')), {
    hasError: true,
    message: 'Render crash',
  });
  assert.equal(appSource.includes('if (auth.startupError)'), true);
  assert.equal(appSource.includes('<StartupConfigurationErrorScreen'), true);
});

test('Production-target guard blocks local dev targeting production and classifyStartupError classifies it cleanly', () => {
  let caught: unknown = null;
  try {
    assertSafeEnvironmentTarget('https://umbvibudlumrbhpewgcd.supabase.co', {
      isDev: true,
      allowProduction: false,
    });
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof Error);
  const classified = classifyStartupError(caught);
  assert.equal(classified.kind, 'production_guard');
  assert.match(classified.message, /safety guard/i);
  assert.doesNotMatch(classified.message, /sb_publishable_|eyJ/);
});

test('initializeAuthSubscription catches synchronous Supabase init errors (missing env / production guard)', () => {
  let startupMessage: string | null = null;
  let userCalls = 0;

  const unsub = initializeAuthSubscription({
    subscribe: () => {
      throw new Error(
        'Missing Supabase configuration. Please set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.'
      );
    },
    onUser: () => {
      userCalls += 1;
    },
    onStartupError: (msg) => {
      startupMessage = msg;
    },
  });

  assert.equal(typeof unsub, 'function');
  assert.equal(userCalls, 0);
  assert.ok(startupMessage);
  assert.match(startupMessage, /Missing Supabase environment configuration/i);
});

test('initializeAuthSubscription surfaces asynchronous getSession failures without unhandled rejections', () => {
  let startupMessage: string | null = null;

  initializeAuthSubscription({
    subscribe: (_onUser, onError) => {
      onError(new Error('Failed to fetch session'));
      return () => {};
    },
    onUser: () => {},
    onStartupError: (msg) => {
      startupMessage = msg;
    },
  });

  assert.ok(startupMessage);
  assert.match(startupMessage, /Unable to initialize Supabase Authentication/i);
});

test('Valid staging configuration initializes normally and ordinary login failures are not startup errors', () => {
  assert.doesNotThrow(() =>
    assertSafeEnvironmentTarget('https://tqphoygneegkuvrruxxf.supabase.co', {
      isDev: true,
      allowProduction: false,
    })
  );

  let startupMessage: string | null = null;
  let receivedUid: string | null = null;

  initializeAuthSubscription({
    subscribe: (onUser) => {
      onUser({
        uid: 'user-1',
        email: 'admin@company.com',
        displayName: 'Admin',
        photoURL: null,
        emailVerified: true,
      });
      return () => {};
    },
    onUser: (user) => {
      receivedUid = user?.uid ?? null;
    },
    onStartupError: (msg) => {
      startupMessage = msg;
    },
  });

  assert.equal(startupMessage, null);
  assert.equal(receivedUid, 'user-1');

  const loginErr = formatAuthError({ code: 'invalid_credentials' });
  assert.match(loginErr, /Invalid company email or password/i);
});
