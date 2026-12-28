import type { Api } from './sync/engine.ts';
import { type Change, Refused, type SyncResponse } from './sync/model.ts';

/** The server could not be reached, or could not answer: whatever was queued stays queued. */
export class Unavailable extends Error {}
export class SignedOut extends Error {}

export interface Session {
  server: string;
  token: string;
  userId: number;
  name: string;
}

export interface Match {
  id: string;
  title: string;
  note: string;
  fix: string;
  severity: string | null;
  site: string;
  score: number;
}

export interface Similar {
  matches: Match[];
  suggestion: { severity: string | null; fix: string } | null;
}

/** What the phone provides: the network, and how to send and receive a file. */
export interface Platform {
  fetch(url: string, init: RequestInit): Promise<Response>;
  /** Returns the HTTP status. */
  uploadFile(url: string, uri: string, headers: Record<string, string>): Promise<number>;
}

/** The computer running `docker compose`, as seen from the Android emulator. */
export const DEFAULT_SERVER = 'http://10.0.2.2:8600';

const clean = (server: string) => server.trim().replace(/\/+$/, '');

async function request(platform: Platform, url: string, init: RequestInit): Promise<Response> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 20_000);
  try {
    return await platform.fetch(url, { ...init, signal: abort.signal });
  } catch {
    throw new Unavailable('No connection to the server.');
  } finally {
    clearTimeout(timer);
  }
}

async function check(response: Response): Promise<Response> {
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as { message?: string | string[] } | null;
  const message = [body?.message ?? `The server answered ${response.status}.`].flat().join(', ');
  if (response.status >= 500 || response.status === 429) throw new Unavailable(message);
  throw new Refused(message);
}

export async function signIn(platform: Platform, server: string, email: string, password: string): Promise<Session> {
  const response = await check(
    await request(platform, `${clean(server)}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password }),
    }),
  );
  const { token, user } = (await response.json()) as { token: string; user: { id: number; name: string } };
  return { server: clean(server), token, userId: user.id, name: user.name };
}

export function client(platform: Platform, session: Session) {
  const authorization = `Bearer ${session.token}`;
  const call = async (path: string, init: RequestInit = {}) => {
    const response = await request(platform, session.server + path, {
      ...init,
      headers: { authorization, ...init.headers },
    });
    if (response.status === 401) throw new SignedOut('Please sign in again.');
    return check(response);
  };

  const api: Api = {
    async sync(cursor: number, changes: Change[]) {
      const response = await call('/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cursor, changes }),
      });
      return (await response.json()) as SyncResponse;
    },
    async upload(photoId, findingId, uri) {
      const url = `${session.server}/photos/${photoId}?finding=${findingId}`;
      let status: number;
      try {
        status = await platform.uploadFile(url, uri, { authorization, 'content-type': 'image/jpeg' });
      } catch {
        throw new Unavailable('No connection to the server.');
      }
      if (status === 401) throw new SignedOut('Please sign in again.');
      if (status >= 500 || status === 429) throw new Unavailable(`The server answered ${status}.`);
      if (status >= 400) throw new Refused(`The server answered ${status}.`);
    },
  };

  return {
    ...api,
    async similar(query: string, exclude: string): Promise<Similar> {
      const search = new URLSearchParams({ q: query.slice(0, 500), exclude });
      return (await (await call(`/defects/similar?${search}`)).json()) as Similar;
    },
    photoSource: (photoId: string) => ({ uri: `${session.server}/photos/${photoId}`, headers: { authorization } }),
  };
}
