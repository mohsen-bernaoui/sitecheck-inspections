/** The summary shown in the app and the report handed to the client, built only from what was recorded. */
import type { Finding } from './sync/model.ts';

const rank = { high: 3, medium: 2, low: 1 };
const rankOf = (severity: string | null) => rank[severity as keyof typeof rank] ?? 0;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function summarise(findings: Finding[]) {
  const defects = findings.filter((f) => f.result === 'defect').sort((a, b) => rankOf(b.severity) - rankOf(a.severity));
  const passed = findings.filter((f) => f.result === 'ok').length;
  const unchecked = findings.length - defects.length - passed;
  const high = defects.filter((f) => f.severity === 'high').length;

  let text = 'Nothing has been checked yet.';
  if (defects.length || passed) {
    const found = defects.length ? `${plural(defects.length, 'defect')}${high ? ` (${high} high)` : ''}` : 'No defects';
    const rest = [passed ? `${plural(passed, 'item')} passed` : '', unchecked ? `${unchecked} not checked` : '']
      .filter(Boolean)
      .join(', ');
    text = `${found}.${rest ? ` ${rest}.` : ''}`;
  }
  return { defects, passed, unchecked, high, text };
}

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text: string) => text.replace(/[&<>"']/g, (c) => escapes[c]);

/** A name a client can file: the inspection and the day, without the characters file systems refuse. */
export function reportFileName(title: string, day: Date): string {
  const name = title
    .replace(/[\\/:*?"<>|#%\s\x00-\x1f]+/g, '-')
    .slice(0, 60)
    .replace(/^[-.]+|[-.]+$/g, '');
  return `${name || 'inspection'}-${day.toISOString().slice(0, 10)}.pdf`;
}

export interface ReportInput {
  title: string;
  site: string;
  address: string;
  inspector: string;
  date: string;
  findings: Finding[];
  /** Photos as data URIs, by finding id. */
  photos: Record<string, string[]>;
  /** Pictures another phone took that could not be downloaded. */
  missingPhotos?: number;
  /** Changes on this phone that have not reached the server. */
  waiting: number;
}

export function reportHtml(input: ReportInput): string {
  const { defects, text } = summarise(input.findings);
  const others = input.findings.filter((f) => f.result !== 'defect');
  const defect = (f: Finding) => `
    <section>
      <h3><span class="${esc(f.severity ?? 'none')}">${esc(f.severity ?? 'not rated')}</span> ${esc(f.title)}</h3>
      ${f.note ? `<p>${esc(f.note)}</p>` : ''}
      ${f.fix ? `<p><b>Fix:</b> ${esc(f.fix)}</p>` : ''}
      ${(input.photos[f.id] ?? []).map((uri) => `<img src="${esc(uri)}" alt="Photo of ${esc(f.title)}">`).join('')}
    </section>`;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    body { font-family: sans-serif; color: #111; margin: 32px; font-size: 13px; }
    h1 { margin: 0; font-size: 22px; } h2 { font-size: 15px; margin-top: 24px; } h3 { font-size: 13px; margin: 0 0 4px; }
    p { margin: 4px 0; white-space: pre-wrap; } .muted { color: #555; }
    section { border-top: 1px solid #ccc; padding: 10px 0; page-break-inside: avoid; }
    img { max-width: 45%; max-height: 220px; margin: 6px 8px 0 0; }
    h3 span { display: inline-block; border: 1px solid #555; border-radius: 3px; padding: 0 6px; margin-right: 6px; }
    .high { background: #b91c1c; border-color: #b91c1c; color: #fff; } .medium { background: #fde68a; }
    table { width: 100%; border-collapse: collapse; } td { border-top: 1px solid #ccc; padding: 6px 0; }
  </style></head><body>
    <h1>${esc(input.title)}</h1>
    <p class="muted">${esc(input.site)}, ${esc(input.address)}<br>${esc(input.date)}, inspected by ${esc(input.inspector)}</p>
    <p><b>${esc(text)}</b></p>
    ${input.waiting ? `<p class="muted">Made on the phone with ${plural(input.waiting, 'change')} not yet sent to the server.</p>` : ''}
    ${input.missingPhotos ? `<p class="muted">${plural(input.missingPhotos, 'photo')} taken on another phone ${input.missingPhotos === 1 ? 'is' : 'are'} not in this report.</p>` : ''}
    ${defects.length ? `<h2>Defects, most serious first</h2>${defects.map(defect).join('')}` : ''}
    ${
      others.length
        ? `<h2>Other items</h2><table>${others
            .map((f) => `<tr><td>${esc(f.title)}</td><td>${f.result === 'ok' ? 'Passed' : 'Not checked'}</td></tr>`)
            .join('')}</table>`
        : ''
    }
  </body></html>`;
}
