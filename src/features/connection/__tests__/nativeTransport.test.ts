import type { ConnectionWebSocket } from '@deepseek-ai/dsh-client-connection/client';

import {
  bootstrapDshConnection,
  createNativeTransport,
  parseDshQrLogin,
  parseDshServerUrl,
  redeemDshQrLogin,
} from '../nativeTransport';
import type {
  DshCredentials,
  NativeFetch,
  NativeTransportOptions,
} from '../types';

const NOW = Date.parse('2026-11-04T20:00:00Z');
const COOKIE =
  'dsh-auth-test=test-cookie-value; Max-Age=3600; Path=/; Expires=Wed, 04 Nov 2026 21:00:00 GMT; HttpOnly; SameSite=Strict; Secure';

function response(
  status: number,
  options: { location?: string; setCookie?: string[] } = {},
): Response {
  const result = new Response(null, {
    status,
    headers: options.location ? { Location: options.location } : undefined,
  });
  Object.defineProperty(result, '_rawHeaders', {
    value: (options.setCookie ?? []).map((value) => ['Set-Cookie', value]),
  });
  return result;
}

function credentials(): DshCredentials {
  return {
    version: 1,
    serverUrl: 'https://dsh.test',
    cookies: [
      {
        name: 'dsh-auth-test',
        value: 'test-cookie-value',
        domain: 'dsh.test',
        path: '/',
        hostOnly: true,
        secure: true,
        httpOnly: true,
        sameSite: 'Strict',
        expiresAt: NOW + 3_600_000,
      },
    ],
  };
}

class FakeWebSocket {
  static last:
    | {
        url: string;
        protocols: string[] | null;
        options: { headers: Record<string, string> };
      }
    | undefined;

  readyState = 0;
  private readonly events = new EventTarget();

  constructor(
    url: string,
    protocols: string[] | null,
    options: { headers: Record<string, string> },
  ) {
    FakeWebSocket.last = { url, protocols, options };
  }

  emit(type: 'open' | 'error'): void {
    this.events.dispatchEvent(new Event(type));
  }

  send(_data: string): void {}
  close(_code?: number, _reason?: string): void {}
  addEventListener = this.events.addEventListener.bind(this.events) as
    ConnectionWebSocket['addEventListener'];
  removeEventListener = this.events.removeEventListener.bind(this.events) as
    ConnectionWebSocket['removeEventListener'];
}

function transportOptions(
  fetch: NativeFetch,
  overrides: Partial<NativeTransportOptions> = {},
): NativeTransportOptions {
  return {
    serverUrl: 'https://dsh.test',
    credentials: credentials(),
    fetch,
    webSocket: FakeWebSocket,
    now: () => NOW,
    ...overrides,
  };
}

describe('DSH server and bootstrap validation', () => {
  it('defaults schemeless servers to HTTPS and normalizes the root URL', () => {
    expect(parseDshServerUrl('dsh.test').href).toBe('https://dsh.test/');
    expect(parseDshServerUrl('https://dsh.test:443').origin).toBe(
      'https://dsh.test',
    );
  });

  it('requires explicit opt-in for HTTP', () => {
    expect(() => parseDshServerUrl('http://localhost:8080')).toThrow(
      'HTTP requires the explicit allowInsecureHttp option',
    );
    expect(
      parseDshServerUrl('http://localhost:8080', { allowInsecureHttp: true })
        .href,
    ).toBe('http://localhost:8080/');
  });

  it.each([
    'https://user:password@dsh.test',
    'https://dsh.test/api',
    'https://dsh.test?token=input',
    'https://dsh.test#fragment',
    'ws://dsh.test',
    'https://dsh.test/path with-space',
  ])('rejects unsafe or unexpected server URL %s', (value) => {
    expect(() => parseDshServerUrl(value)).toThrow();
  });

  it('bounds server and launch-token inputs', () => {
    expect(() => parseDshServerUrl(`https://${'a'.repeat(3000)}`)).toThrow(
      'DSH server URL is too long',
    );
    expect(() =>
      bootstrapDshConnection({
        serverUrl: 'dsh.test',
        launchToken: 'x'.repeat(513),
        fetch: jest.fn(),
      }),
    ).rejects.toThrow('DSH launch token is too long');
    expect(() =>
      bootstrapDshConnection({
        serverUrl: 'dsh.test',
        launchToken: 'not a token',
        fetch: jest.fn(),
      }),
    ).rejects.toThrow('Invalid DSH launch token');
  });

  function bootstrap(fetch: NativeFetch) {
    return bootstrapDshConnection({
      serverUrl: 'https://dsh.test',
      launchToken: 'test-launch-token',
      fetch,
      now: NOW,
    });
  }

  it('exchanges the token for a session that outlives one socket', async () => {
    const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
    fetch
      .mockResolvedValueOnce(response(303, { location: './', setCookie: [COOKIE] }))
      .mockResolvedValueOnce(response(404));

    const result = await bootstrap(fetch);

    // The server deletes a /connect credential when its socket closes.
    const [input, init] = fetch.mock.calls[0];
    expect(String(input)).toBe('https://dsh.test/?token=test-launch-token');
    expect(init).toMatchObject({
      method: 'GET',
      credentials: 'omit',
      redirect: 'manual',
    });
    expect(new Headers(init?.headers).get('Origin')).toBe('https://dsh.test');
    expect(result).toEqual(credentials());
    expect(JSON.stringify(result)).not.toContain('test-launch-token');

    // The check that the session works carries the cookie, never the token.
    expect(fetch).toHaveBeenCalledTimes(2);
    const [checkUrl, checkInit] = fetch.mock.calls[1];
    expect(String(checkUrl)).toBe('https://dsh.test/api/remote.mux');
    expect(new Headers(checkInit?.headers).get('Cookie')).toBe('dsh-auth-test=test-cookie-value');
  });

  it.each([
    ['another host', 'https://evil.test/', 'DSH redirect authority does not match the server'],
    ['another path', './api/remote.mux', 'Invalid DSH bootstrap redirect'],
    ['a query', './?next=x', 'Invalid DSH bootstrap redirect'],
  ])('sends nothing more after a sign-in redirect to %s', async (_case, location, message) => {
    const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
    fetch.mockResolvedValue(response(303, { location, setCookie: [COOKIE] }));

    await expect(bootstrap(fetch)).rejects.toThrow(message);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('separates a refused token from an unreachable server', async () => {
    await expect(bootstrap(async () => response(401))).rejects.toThrow(
      'DSH bootstrap returned HTTP 401',
    );
    await expect(bootstrap(async () => {
      throw new Error('connection refused');
    })).rejects.toThrow('DSH bootstrap request failed');
  });

  it.each([401, 403])('fails sign-in when the API answers the new session with %i', async (status) => {
    const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
    fetch
      .mockResolvedValueOnce(response(303, { location: './', setCookie: [COOKIE] }))
      .mockResolvedValueOnce(response(status));

    await expect(bootstrap(fetch)).rejects.toThrow(`DSH refused the new session with HTTP ${status}`);
  });

  it('redacts token-bearing native fetch failures', async () => {
    const fetch: NativeFetch = async () => {
      throw new Error(
        'failed https://dsh.test/?token=test-launch-token',
      );
    };

    let message = '';
    try {
      await bootstrapDshConnection({
        serverUrl: 'dsh.test',
        launchToken: 'test-launch-token',
        fetch,
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toBe('DSH bootstrap request failed');
    expect(message).not.toContain('test-launch-token');
  });
});

describe('authenticated native transport', () => {
  beforeEach(() => {
    FakeWebSocket.last = undefined;
  });

  it('resolves document-relative RPC routes and injects authentication', async () => {
    const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
    fetch.mockResolvedValue(response(200));
    const transport = createNativeTransport(transportOptions(fetch));

    await transport.fetch('api/workspace.list', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });

    const [input, init] = fetch.mock.calls[0];
    expect(String(input)).toBe('https://dsh.test/api/workspace.list');
    expect(init).toMatchObject({
      method: 'POST',
      body: '{}',
      credentials: 'omit',
      redirect: 'manual',
    });
    const headers = new Headers(init?.headers);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('Origin')).toBe('https://dsh.test');
    expect(headers.get('Cookie')).toBe('dsh-auth-test=test-cookie-value');
    expect(transport.streamBaseUrl).toBe('https://dsh.test/');
  });

  it('rejects cross-authority RPC URLs and redirects before exposing a response', async () => {
    const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
    fetch.mockResolvedValue(
      response(302, { location: 'https://evil.test/api/remote.mux' }),
    );
    const transport = createNativeTransport(transportOptions(fetch));

    await expect(
      transport.fetch('https://evil.test/api/workspace.list', {}),
    ).rejects.toThrow('DSH transport URL authority does not match the server');
    expect(fetch).not.toHaveBeenCalled();

    await expect(transport.fetch('api/workspace.list', {})).rejects.toThrow(
      'DSH redirect authority does not match the server',
    );
  });

  it('constructs an EventTarget-compatible WebSocket with headers', () => {
    const fetch: NativeFetch = async () => response(200);
    const transport = createNativeTransport(transportOptions(fetch));

    const socket = transport.createWebSocket(
      'https://dsh.test/api/remote.mux',
    );

    expect(socket.readyState).toBe(0);
    expect(FakeWebSocket.last).toEqual({
      url: 'wss://dsh.test/api/remote.mux',
      protocols: [],
      options: {
        headers: {
          Origin: 'https://dsh.test',
          Cookie: 'dsh-auth-test=test-cookie-value',
        },
      },
    });
    expect(() =>
      transport.createWebSocket('wss://evil.test/api/remote.mux'),
    ).toThrow('DSH WebSocket authority does not match the server');
    expect(() =>
      transport.createWebSocket('http://dsh.test/api/remote.mux'),
    ).toThrow('DSH WebSocket authority does not match the server');
    expect(FakeWebSocket.last?.url).toBe('wss://dsh.test/api/remote.mux');
  });

  describe('after a refused socket', () => {
    beforeEach(() => { jest.useFakeTimers(); });
    afterEach(() => { jest.useRealTimers(); });

    function refusedSocket(fetch: NativeFetch, overrides: Partial<NativeTransportOptions> = {}) {
      const onAuthenticationFailure = jest.fn();
      const transport = createNativeTransport(
        transportOptions(fetch, { onAuthenticationFailure, ...overrides }),
      );
      const socket = transport.createWebSocket('https://dsh.test/api/remote.mux') as
        unknown as FakeWebSocket;
      return { socket, onAuthenticationFailure };
    }
    const settle = (ms = 60_000) => jest.advanceTimersByTimeAsync(ms);

    it('reports a session the server still refuses seconds later', async () => {
      const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
      fetch.mockImplementation(async () => response(401));
      const { socket, onAuthenticationFailure } = refusedSocket(fetch);

      socket.emit('error');
      await settle(1_000);
      expect(onAuthenticationFailure).not.toHaveBeenCalled();
      await settle();

      expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
        'https://dsh.test/api/remote.mux',
        'https://dsh.test/api/remote.mux',
      ]);
      expect(onAuthenticationFailure).toHaveBeenCalledTimes(1);
    });

    // DSH 0.3 answers 401 to a valid cookie for a moment while it starts.
    it.each([
      ['a refused socket', false],
      ['an API call', true],
    ])('keeps the login when a starting server answers one 401 after %s', async (_case, viaApi) => {
      const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
      fetch.mockImplementation(async () => response(404)).mockResolvedValueOnce(response(401));
      const onAuthenticationFailure = jest.fn();
      const transport = createNativeTransport(
        transportOptions(fetch, { onAuthenticationFailure }),
      );

      if (viaApi) await transport.fetch('api/workspace.list', {});
      else (transport.createWebSocket('/api/remote.mux') as unknown as FakeWebSocket).emit('error');
      await settle();

      expect(onAuthenticationFailure).not.toHaveBeenCalled();
    });

    it('runs one check at a time and gives up on one that hangs', async () => {
      let open = 0;
      const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
      fetch.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
        open += 1;
        init?.signal?.addEventListener('abort', () => {
          open -= 1;
          reject(new Error('aborted'));
        });
      }));
      const { socket } = refusedSocket(fetch);

      for (let i = 0; i < 8; i += 1) {
        socket.emit('error');
        await settle(100);
      }
      expect(open).toBe(1);

      await settle();
      expect(open).toBe(0);
      socket.emit('error');
      await settle(100);
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('stops between the two answers when the connection ends', async () => {
      const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
      fetch.mockImplementation(async () => response(401));
      const owner = new AbortController();
      const { socket, onAuthenticationFailure } = refusedSocket(fetch, { signal: owner.signal });

      socket.emit('error');
      await settle(1_000);
      owner.abort();
      await settle(0);
      expect(jest.getTimerCount()).toBe(0);
      await settle();

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(onAuthenticationFailure).not.toHaveBeenCalled();
    });

    it.each<[string, NativeFetch]>([
      ['is unreachable', async () => { throw new Error('connection refused'); }],
      ['is unavailable', async () => response(503)],
      ['still accepts the session', async () => response(404)],
      ['redirects elsewhere', async () => response(302, { location: 'https://evil.test/' })],
    ])('keeps the login when the server %s', async (_case, fetch) => {
      const { socket, onAuthenticationFailure } = refusedSocket(fetch);
      socket.emit('error');
      await settle();
      expect(onAuthenticationFailure).not.toHaveBeenCalled();
    });

    it('does not check a socket that had opened, or a connection that has ended', async () => {
      const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
      fetch.mockResolvedValue(response(401));

      const opened = refusedSocket(fetch);
      opened.socket.emit('open');
      opened.socket.emit('error');

      const owner = new AbortController();
      const ended = refusedSocket(fetch, { signal: owner.signal });
      owner.abort();
      ended.socket.emit('error');

      await settle();
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  it('refreshes in-memory cookies from RPC Set-Cookie headers', async () => {
    const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
    fetch
      .mockResolvedValueOnce(
        response(200, {
          setCookie: [
            'dsh-auth-test=refreshed-test-value; Max-Age=120; Path=/; Secure; HttpOnly',
          ],
        }),
      )
      .mockResolvedValueOnce(response(200));
    const onCredentialsChange = jest.fn();
    const transport = createNativeTransport(
      transportOptions(fetch, { onCredentialsChange }),
    );

    await transport.fetch('api/workspace.list', {});
    expect(transport.getCredentials().cookies[0]).toMatchObject({
      value: 'refreshed-test-value',
      expiresAt: NOW + 120_000,
    });
    expect(onCredentialsChange).toHaveBeenCalledWith(
      transport.getCredentials(),
    );

    await transport.fetch('api/workspace.list', {});
    const headers = new Headers(fetch.mock.calls[1][1]?.headers);
    expect(headers.get('Cookie')).toBe(
      'dsh-auth-test=refreshed-test-value',
    );
  });

  it('reports a repeated HTTP 401 to the connection owner', async () => {
    jest.useFakeTimers();
    const onAuthenticationFailure = jest.fn();
    const transport = createNativeTransport(transportOptions(
      async () => response(401),
      { onAuthenticationFailure },
    ));

    await transport.fetch('api/workspace.list', {});
    await jest.advanceTimersByTimeAsync(60_000);
    jest.useRealTimers();
    expect(onAuthenticationFailure).toHaveBeenCalledTimes(1);
  });

  it('reports server-side credential deletion to the connection owner', async () => {
    const onAuthenticationFailure = jest.fn();
    const onCredentialsChange = jest.fn();
    const transport = createNativeTransport(transportOptions(
      async () => response(200, {
        setCookie: ['dsh-auth-test=; Max-Age=0; Path=/; Secure; HttpOnly'],
      }),
      { onAuthenticationFailure, onCredentialsChange },
    ));

    await transport.fetch('api/workspace.list', {});
    expect(onCredentialsChange).toHaveBeenCalledWith({
      version: 1,
      serverUrl: 'https://dsh.test',
      cookies: [],
    });
    expect(onAuthenticationFailure).toHaveBeenCalledTimes(1);
  });
});

describe('DSH QR sign-in', () => {
  const TICKET = `test_qr_ticket_${'x'.repeat(28)}`;
  const QR = `https://dsh.test/?login=qr#${TICKET}`;

  function errorMessage(run: () => unknown): string {
    try {
      run();
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return '';
  }

  it('reads the server and one-time ticket from a dsh login QR code', () => {
    expect(parseDshQrLogin(QR)).toEqual({
      serverUrl: 'https://dsh.test',
      ticket: TICKET,
    });
  });

  it.each([
    ['a path', `https://dsh.test/app/?login=qr#${TICKET}`],
    ['a launch token', `https://dsh.test/?login=qr&token=x#${TICKET}`],
    ['another login mode', `https://dsh.test/?login=pair#${TICKET}`],
    ['a short ticket', `https://dsh.test/?login=qr#${TICKET.slice(1)}`],
    ['a long ticket', `https://dsh.test/?login=qr#${TICKET}x`],
    ['a backslash authority', `https:\\\\evil.test\\@dsh.test/?login=qr#${TICKET}`],
    ['no ticket', 'https://dsh.test/?login=qr'],
    ['user info', `https://user@dsh.test/?login=qr#${TICKET}`],
    ['plain HTTP', `http://dsh.test/?login=qr#${TICKET}`],
    ['a non-URL', 'not a url'],
  ])('rejects a code with %s without echoing the ticket', (_case, input) => {
    const message = errorMessage(() => parseDshQrLogin(input));
    expect(message).not.toBe('');
    expect(message).not.toContain(TICKET);
  });

  it('allows HTTP only with explicit opt-in', () => {
    expect(
      parseDshQrLogin(`http://dsh.test:47123/?login=qr#${TICKET}`, {
        allowInsecureHttp: true,
      }).serverUrl,
    ).toBe('http://dsh.test:47123');
  });

  it('posts the ticket once and keeps the returned session cookie', async () => {
    const fetch: jest.MockedFunction<NativeFetch> = jest.fn();
    fetch.mockResolvedValue(response(204, { setCookie: [COOKIE] }));

    const result = await redeemDshQrLogin({ qrUrl: QR, fetch, now: NOW });

    expect(fetch).toHaveBeenCalledTimes(1);
    const [input, init] = fetch.mock.calls[0];
    expect(String(input)).toBe('https://dsh.test/?login=qr');
    expect(init).toMatchObject({
      method: 'POST',
      body: TICKET,
      credentials: 'omit',
      redirect: 'manual',
    });
    const headers = new Headers(init?.headers);
    expect(headers.get('Content-Type')).toBe('text/plain');
    expect(headers.get('Origin')).toBe('https://dsh.test');
    expect(result).toEqual(credentials());
    expect(JSON.stringify(result)).not.toContain(TICKET);
  });

  it('reports a used or expired code', async () => {
    const fetch: NativeFetch = async () => response(410);
    await expect(redeemDshQrLogin({ qrUrl: QR, fetch })).rejects.toMatchObject({
      reason: 'used-or-expired',
      message: 'DSH sign-in QR code is invalid, expired, or already used',
    });
  });

  it('reports a refused sign-in by status', async () => {
    const fetch: NativeFetch = async () => response(403);
    await expect(redeemDshQrLogin({ qrUrl: QR, fetch })).rejects.toMatchObject({
      reason: 'refused',
    });
  });

  it('reports an unparseable code as invalid before any request', async () => {
    const fetch = jest.fn();
    await expect(
      redeemDshQrLogin({ qrUrl: 'https://dsh.test/?login=qr#short', fetch }),
    ).rejects.toMatchObject({ reason: 'invalid-code' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a success without a session cookie', async () => {
    const fetch: NativeFetch = async () => response(204);
    await expect(redeemDshQrLogin({ qrUrl: QR, fetch, now: NOW })).rejects.toMatchObject({
      reason: 'refused',
      message: 'DSH QR sign-in did not return reusable credentials',
    });
  });

  it('redacts native fetch failures', async () => {
    const fetch: NativeFetch = async () => {
      throw new Error(`failed with body ${TICKET}`);
    };
    await expect(redeemDshQrLogin({ qrUrl: QR, fetch })).rejects.toMatchObject({
      reason: 'unreachable',
      message: 'DSH QR sign-in request failed',
    });
  });
});
