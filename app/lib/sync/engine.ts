import { type Change, Refused, type SyncResponse } from './model.ts';
import { BATCH, type Store } from './store.ts';

export interface Api {
  sync(cursor: number, changes: Change[]): Promise<SyncResponse>;
  upload(photoId: string, findingId: string, uri: string): Promise<void>;
}

export interface Report {
  sent: number;
  conflicts: number;
  refused: number;
  photos: number;
}

/**
 * Sends what is queued, fetches what changed, then sends photos. A failure part way leaves the rest queued,
 * and sending something twice is harmless, so it can simply be run again. Calls made while one is running
 * share its result.
 */
export function syncer(store: Store, api: Api): () => Promise<Report> {
  let running: Promise<Report> | null = null;
  return () => (running ??= run(store, api).finally(() => (running = null)));
}

async function run(store: Store, api: Api): Promise<Report> {
  const report: Report = { sent: 0, conflicts: 0, refused: 0, photos: 0 };
  for (;;) {
    const batch = await store.take();
    // If this throws, the store still holds what was sent and sends the same again next time.
    const response: SyncResponse = await api.sync(batch.cursor, batch.changes);
    await store.settle(batch, response);
    report.sent += batch.changes.length;
    report.conflicts += response.results.filter((r) => r.status === 'conflict').length;
    report.refused += response.results.filter((r) => r.status === 'rejected').length;
    if (batch.changes.length < BATCH) break;
  }
  for (const photo of await store.photosToSend()) {
    try {
      await api.upload(photo.id, photo.finding_id, photo.uri);
      await store.photoDone(photo.id, 'sent');
      report.photos++;
    } catch (error) {
      // One photo the server will not take must not hold back the others.
      if (!(error instanceof Refused)) throw error;
      await store.photoDone(photo.id, 'refused');
    }
  }
  return report;
}
