import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../db/database.js';
import { embed } from './embedder.js';

export interface Match {
  id: string;
  title: string;
  note: string;
  fix: string;
  severity: 'low' | 'medium' | 'high' | null;
  site: string;
  score: number;
}

/**
 * Below this cosine similarity two defects are not treated as the same kind of thing.
 * Chosen from measurements (test/similar.eval.test.ts): off-topic sentences score up to 0.32.
 */
export const SIMILAR_ENOUGH = 0.37;

@Injectable()
export class SuggestService {
  constructor(@Inject(Database) private readonly db: Database) {}

  /** Past defects that were given a fix, closest in meaning first. */
  async similar(orgId: number, text: string, exclude?: string): Promise<Match[]> {
    const vector = JSON.stringify(await embed(text));
    return this.db.query<Match & Record<string, unknown>>(
      `select f.id, f.title, f.note, f.fix, f.severity, s.name as site,
              round((1 - (f.embedding <=> $1::vector))::numeric, 3)::float as score
         from findings f
         join inspections i on i.id = f.inspection_id
         join sites s on s.id = i.site_id
        where s.org_id = $4 and f.result = 'defect' and not f.deleted and not i.deleted and f.fix <> '' and f.embedding is not null
          and f.id is distinct from $2::uuid and 1 - (f.embedding <=> $1::vector) >= $3
        order by f.embedding <=> $1::vector
        limit 3`,
      [vector, exclude ?? null, SIMILAR_ENOUGH, orgId],
    );
  }

  /** Severity by similarity-weighted vote; the fix from the closest one. Null when nothing is close. */
  static suggestion(matches: Match[]): { severity: string | null; fix: string } | null {
    if (matches.length === 0) return null;
    const votes = new Map<string, number>();
    for (const m of matches) {
      if (m.severity) votes.set(m.severity, (votes.get(m.severity) ?? 0) + m.score);
    }
    const severity = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return { severity, fix: matches[0].fix };
  }
}
