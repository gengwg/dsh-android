import type { ConnectionWebSocket } from '@deepseek-ai/dsh-client-connection/client';
import { fetch as expoFetch } from 'expo/fetch';

import {
  createCookieHeader,
  getSetCookieHeaders,
  mergeCookies,
  parseSetCookieHeaders,
  validateStoredCookies,
} from './cookie';
import type {
  BootstrapDshConnectionOptions,
  DshCookie,
  DshCredentials,
  DshQrLogin,
  NativeTransport,
  NativeTransportOptions,
  NativeWebSocketConstructor,
  RedeemDshQrLoginOptions,
  ServerUrlOptions,
} from './types';

const MAX_SERVER_URL_LENGTH = 2048;
const MAX_LAUNCH_TOKEN_LENGTH = 512;
const MAX_TRANSPORT_URL_LENGTH = 8192;
const MAX_LOCATION_LENGTH = 4096;
const REMOTE_MUX_PATH = '/api/remote.mux';
// dsh refuses invitation URLs over 2331 bytes, the QR code capacity it targets.
const MAX_QR_LOGIN_LENGTH = 2331;
const QR_LOGIN_SEARCH = '?login=qr';
const SESSION_CHECK_TIMEOUT_MS = 10_000;
const SESSION_RECHECK_DELAY_MS = 5_000;

function invalidServerUrl(): never {
  throw new Error('Invalid DSH server URL');
}

export function parseDshServerUrl(
  input: string,
  options: ServerUrlOptions = {},
): URL {
  if (input.length > MAX_SERVER_URL_LENGTH) {
    throw new Error('DSH server URL is too long');
  }
  let value = input.trim();
  if (value.length === 0 || /\s/.test(value)) invalidServerUrl();
  if (value.includes('?') || value.includes('#')) {
    throw new Error('DSH server URL must not contain a query or fragment');
  }
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(value)) value = `https://${value}`;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    invalidServerUrl();
  }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.host.length === 0 ||
    url.username.length > 0 ||
    url.password.length > 0 ||
    /^https?:\/\/[^/]*@/i.test(value)
  ) {
    invalidServerUrl();
  }
  if (url.protocol === 'http:' && options.allowInsecureHttp !== true) {
    throw new Error('HTTP requires the explicit allowInsecureHttp option');
  }
  if (url.pathname !== '/') {
    throw new Error('DSH server URL must not contain a path');
  }
  return url;
}

function resolveTransportUrl(input: string | URL, server: URL): URL {
  const value = String(input);
  if (value.length > MAX_TRANSPORT_URL_LENGTH) {
    throw new Error('DSH transport URL is too long');
  }
  let url: URL;
  try {
    url = new URL(value, server);
  } catch {
    throw new Error('Invalid DSH transport URL');
  }
  if (url.username || url.password || url.hash) {
    throw new Error('Invalid DSH transport URL');
  }
  if (url.origin !== server.origin) {
    throw new Error('DSH transport URL authority does not match the server');
  }
  return url;
}

function resolveWebSocketUrl(input: string | URL, server: URL): URL {
  const value = String(input);
  if (value.length > MAX_TRANSPORT_URL_LENGTH) {
    throw new Error('DSH transport URL is too long');
  }
  let url: URL;
  try {
    url = new URL(value, server);
  } catch {
    throw new Error('Invalid DSH WebSocket URL');
  }
  if (url.username || url.password || url.hash) {
    throw new Error('Invalid DSH WebSocket URL');
  }

  const secure = server.protocol === 'https:';
  const expectedProtocol = secure ? 'wss:' : 'ws:';
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    if (url.protocol !== server.protocol) {
      throw new Error('DSH WebSocket authority does not match the server');
    }
    url.protocol = expectedProtocol;
  }
  if (url.protocol !== expectedProtocol || url.host !== server.host) {
    throw new Error('DSH WebSocket authority does not match the server');
  }
  return url;
}

function validateResponseAuthority(response: Response, server: URL): void {
  if (!response.url) return;
  try {
    if (new URL(response.url).origin !== server.origin) {
      throw new Error('DSH response authority does not match the server');
    }
  } catch {
    throw new Error('DSH response authority does not match the server');
  }
}

function redirectTarget(response: Response, requestUrl: URL, server: URL): URL | null {
  if (response.status < 300 || response.status >= 400) return null;
  const location = response.headers.get('location');
  if (location === null) return null;
  if (location.length > MAX_LOCATION_LENGTH) {
    throw new Error('DSH redirect location is too long');
  }

  let target: URL;
  try {
    target = new URL(location, requestUrl);
  } catch {
    throw new Error('Invalid DSH redirect location');
  }
  if (target.origin !== server.origin || target.username || target.password) {
    throw new Error('DSH redirect authority does not match the server');
  }
  return target;
}

function cloneCookies(cookies: readonly DshCookie[]): DshCookie[] {
  return cookies.map((cookie) => ({ ...cookie }));
}

function launchToken(value: string): string {
  if (value.length > MAX_LAUNCH_TOKEN_LENGTH) {
    throw new Error('DSH launch token is too long');
  }
  const token = value.trim();
  if (!/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error('Invalid DSH launch token');
  }
  return token;
}

/**
 * Exchanges a launch token as opening its link in a browser does, for a session
 * that survives reconnects and restarts. The server deletes the credential from
 * its /connect exchange when the first socket using it closes.
 */
export async function bootstrapDshConnection(
  options: BootstrapDshConnectionOptions,
): Promise<DshCredentials> {
  const server = parseDshServerUrl(options.serverUrl, options);
  const token = launchToken(options.launchToken);
  const signInUrl = new URL('/', server);
  signInUrl.searchParams.set('token', token);
  const doFetch = options.fetch ?? expoFetch;
  let response: Response;
  try {
    response = await doFetch(signInUrl, {
      method: 'GET',
      headers: { Origin: server.origin },
      credentials: 'omit',
      redirect: 'manual',
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
  } catch {
    // Native errors can contain the token-bearing request URL.
    throw new Error('DSH bootstrap request failed');
  }

  validateResponseAuthority(response, server);
  if (response.status !== 303) {
    throw new Error(`DSH bootstrap returned HTTP ${response.status}`);
  }
  const target = redirectTarget(response, signInUrl, server);
  if (
    target === null ||
    target.pathname !== '/' ||
    target.search ||
    target.hash
  ) {
    throw new Error('Invalid DSH bootstrap redirect');
  }

  const parsed = parseSetCookieHeaders(getSetCookieHeaders(response), {
    url: server,
    now: options.now,
  });
  const cookies = mergeCookies([], parsed, options.now);
  if (cookies.length === 0) {
    throw new Error('DSH bootstrap did not return reusable credentials');
  }

  // The page signs in on any host name; only the API refuses one the server does not trust.
  const transport = createNativeTransport({
    serverUrl: server.origin,
    allowInsecureHttp: options.allowInsecureHttp,
    credentials: { version: 1, serverUrl: server.origin, cookies },
    fetch: doFetch,
    now: () => options.now ?? Date.now(),
  });
  const { status } = await transport.fetch(REMOTE_MUX_PATH, { signal: options.signal });
  if (status === 401 || status === 403) {
    throw new Error(`DSH refused the new session with HTTP ${status}`);
  }
  return transport.getCredentials();
}

export type DshQrLoginFailure = 'invalid-code' | 'unreachable' | 'used-or-expired' | 'refused';

/** A QR sign-in failure with the step that failed; messages never include the ticket. */
export class DshQrLoginError extends Error {
  constructor(
    readonly reason: DshQrLoginFailure,
    message: string,
  ) {
    super(message);
    this.name = 'DshQrLoginError';
  }
}

function invalidQrLogin(): never {
  throw new DshQrLoginError('invalid-code', 'Invalid DSH sign-in QR code');
}

/** Reads dsh's single-use Remote login invitation: `<root>?login=qr#<ticket>`. */
export function parseDshQrLogin(
  input: string,
  options: ServerUrlOptions = {},
): DshQrLogin {
  const value = input.trim();
  if (value.length > MAX_QR_LOGIN_LENGTH) invalidQrLogin();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    invalidQrLogin();
  }
  const ticket = url.hash.slice(1);
  if (url.search !== QR_LOGIN_SEARCH || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) {
    invalidQrLogin();
  }
  let server: URL;
  try {
    server = parseDshServerUrl(`${url.protocol}//${url.host}${url.pathname}`, options);
  } catch {
    invalidQrLogin();
  }
  if (url.username || url.password || /^https?:\/\/[^/]*@/i.test(value)) invalidQrLogin();
  return { serverUrl: server.origin, ticket };
}

export async function redeemDshQrLogin(
  options: RedeemDshQrLoginOptions,
): Promise<DshCredentials> {
  const { serverUrl, ticket } = parseDshQrLogin(options.qrUrl, options);
  const server = new URL(serverUrl);
  const loginUrl = new URL(`/${QR_LOGIN_SEARCH}`, server);
  const doFetch = options.fetch ?? expoFetch;
  let response: Response;
  try {
    response = await doFetch(loginUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Origin: server.origin },
      body: ticket,
      credentials: 'omit',
      redirect: 'manual',
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
  } catch {
    // Native errors can echo the request body.
    throw new DshQrLoginError('unreachable', 'DSH QR sign-in request failed');
  }

  try {
    validateResponseAuthority(response, server);
  } catch {
    throw new DshQrLoginError('refused', 'DSH response authority does not match the server');
  }
  if (response.status === 410) {
    throw new DshQrLoginError(
      'used-or-expired',
      'DSH sign-in QR code is invalid, expired, or already used',
    );
  }
  if (response.status !== 204) {
    throw new DshQrLoginError('refused', `DSH QR sign-in returned HTTP ${response.status}`);
  }
  let cookies: DshCookie[];
  try {
    const parsed = parseSetCookieHeaders(getSetCookieHeaders(response), {
      url: server,
      now: options.now,
    });
    cookies = mergeCookies([], parsed, options.now);
  } catch (error) {
    throw new DshQrLoginError(
      'refused',
      error instanceof Error ? error.message : 'Invalid DSH QR sign-in response',
    );
  }
  if (cookies.length === 0) {
    throw new DshQrLoginError('refused', 'DSH QR sign-in did not return reusable credentials');
  }
  return { version: 1, serverUrl: server.origin, cookies };
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });
}

export function createNativeTransport(options: NativeTransportOptions): NativeTransport {
  const server = parseDshServerUrl(options.serverUrl, options);
  if (options.credentials.version !== 1) {
    throw new Error('Unsupported DSH credential version');
  }
  let credentialServer: URL;
  try {
    credentialServer = parseDshServerUrl(options.credentials.serverUrl, options);
  } catch {
    throw new Error('Invalid stored DSH credentials');
  }
  if (credentialServer.origin !== server.origin) {
    throw new Error('Stored credentials belong to a different DSH server');
  }

  const now = options.now ?? Date.now;
  let cookies = validateStoredCookies(options.credentials.cookies, {
    url: server,
    now: now(),
  });
  if (cookies.length === 0) {
    throw new Error('DSH authentication credentials are missing or expired');
  }
  const doFetch = options.fetch ?? expoFetch;
  const WebSocketImpl =
    options.webSocket ?? (globalThis.WebSocket as NativeWebSocketConstructor);

  const snapshot = (): DshCredentials => ({
    version: 1,
    serverUrl: server.origin,
    cookies: cloneCookies(cookies),
  });
  const cookieHeader = (url: URL): string => {
    const header = createCookieHeader(cookies, url, now());
    if (!header) {
      options.onAuthenticationFailure?.();
      throw new Error('DSH authentication credentials are missing or expired');
    }
    return header;
  };
  const refreshCookies = (response: Response, requestUrl: URL): void => {
    const headers = getSetCookieHeaders(response);
    if (headers.length === 0) return;
    const updates = parseSetCookieHeaders(headers, { url: requestUrl, now: now() });
    cookies = mergeCookies(cookies, updates, now());
    options.onCredentialsChange?.(snapshot());
    if (cookies.length === 0) options.onAuthenticationFailure?.();
  };

  const authenticatedFetch = async (
    input: string | URL,
    init: RequestInit,
  ): Promise<Response> => {
    const requestUrl = resolveTransportUrl(input, server);
    const headers = new Headers(init.headers);
    headers.set('Origin', server.origin);
    headers.set('Cookie', cookieHeader(requestUrl));

    let response: Response;
    try {
      response = await doFetch(requestUrl, {
        ...init,
        headers,
        credentials: 'omit',
        redirect: 'manual',
      });
    } catch {
      throw new Error('DSH request failed');
    }
    validateResponseAuthority(response, server);
    redirectTarget(response, requestUrl, server);
    if (response.status === 401) void checkSession();
    refreshCookies(response, requestUrl);
    return response;
  };

  const sessionRefused = async (): Promise<boolean> => {
    if (options.signal?.aborted) return false;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), SESSION_CHECK_TIMEOUT_MS);
    try {
      const { status } = await authenticatedFetch(REMOTE_MUX_PATH, {
        signal: options.signal
          ? AbortSignal.any([options.signal, timeout.signal])
          : timeout.signal,
      });
      return status === 401;
    } catch {
      // An unreachable server says nothing about the session.
      return false;
    } finally {
      clearTimeout(timer);
    }
  };

  // A socket does not say why it was refused; the same route over HTTP does.
  // DSH also answers 401 to a good session for a moment while it starts, so only
  // a second 401, seconds later, ends the session.
  let checking = false;
  const checkSession = async (): Promise<void> => {
    if (checking || !options.onAuthenticationFailure) return;
    checking = true;
    if (await sessionRefused()) {
      await pause(SESSION_RECHECK_DELAY_MS, options.signal);
      if (await sessionRefused()) options.onAuthenticationFailure();
    }
    checking = false;
  };

  return {
    streamBaseUrl: server.href,
    fetch: authenticatedFetch,
    createWebSocket(input) {
      const url = resolveWebSocketUrl(input, server);
      const headers = { Origin: server.origin, Cookie: cookieHeader(url) };
      let socket: ConnectionWebSocket;
      try {
        socket = new WebSocketImpl(url.href, [], { headers });
      } catch {
        throw new Error('DSH WebSocket could not be created');
      }
      socket.addEventListener('error', checkSession);
      socket.addEventListener('open', () => {
        socket.removeEventListener('error', checkSession);
      }, { once: true });
      return socket;
    },
    getCredentials: snapshot,
  };
}
