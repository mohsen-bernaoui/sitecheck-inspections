import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { Account } from './app-context';
import { dataUri, fetchPhoto } from './native';
import { reportFileName, reportHtml } from './report';
import type { Finding, Inspection, Site } from './sync/model';

/** Builds the PDF on the phone, so it works with no signal, and opens the share sheet. */
export async function shareReport(
  { store, api, session }: Account,
  inspection: Inspection,
  site: Site | undefined,
  findings: Finding[],
  waiting: number,
) {
  const photos: Record<string, string[]> = {};
  let missingPhotos = 0;
  for (const finding of findings.filter((f) => f.result === 'defect')) {
    photos[finding.id] = [];
    for (const photo of await store.photos(finding.id)) {
      try {
        photos[finding.id].push(await dataUri(photo.uri ?? (await fetchPhoto(photo.id, api.photoSource(photo.id)))));
      } catch {
        // Taken on another phone and not reachable now: the report says how many are missing.
        missingPhotos++;
      }
    }
  }
  const html = reportHtml({
    title: inspection.title,
    site: site?.name ?? 'Unknown site',
    address: site?.address ?? '',
    inspector: session.name,
    date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
    findings,
    photos,
    missingPhotos,
    waiting,
  });
  const { uri } = await Print.printToFileAsync({ html });
  // The printer names its file at random; the client gets one they can recognise.
  const named = new File(Paths.cache, reportFileName(inspection.title, new Date()));
  await new File(uri).copy(named, { overwrite: true });
  await Sharing.shareAsync(named.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Share report' });
}
