/** The phone's side of what the testable code asks for: a database, the network and files. */
import { File, Paths, UploadType } from 'expo-file-system';
import { openDatabaseAsync } from 'expo-sqlite';
import type { Platform } from './api.ts';
import type { Db } from './sync/db.ts';

export async function openDb(name: string): Promise<Db> {
  const db = await openDatabaseAsync(name);
  return {
    run: (sql, params = []) => db.runAsync(sql, params),
    all: <T,>(sql: string, params: (string | number | null)[] = []) => db.getAllAsync<T>(sql, params),
  };
}

export const platform: Platform = {
  fetch: (url, init) => fetch(url, init),
  async uploadFile(url, uri, headers) {
    const result = await new File(uri).upload(url, { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, headers });
    return result.status;
  },
};

/** Moves a picture out of the cache, which Android may empty before it has been uploaded. */
export async function keepPhoto(id: string, from: string): Promise<string> {
  const to = new File(Paths.document, `${id}.jpg`);
  await new File(from).copy(to);
  return to.uri;
}

export const dataUri = async (uri: string) => `data:image/jpeg;base64,${await new File(uri).base64()}`;

/** A picture another phone took, fetched into the cache so it can go in a report. */
export async function fetchPhoto(id: string, source: { uri: string; headers: Record<string, string> }): Promise<string> {
  const to = new File(Paths.cache, `${id}.jpg`);
  if (!to.exists) await File.downloadFileAsync(source.uri, to, { headers: source.headers });
  return to.uri;
}
