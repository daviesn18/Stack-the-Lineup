// Android: print a PDF (the system print screen previews it and can save it),
// or share it to another app. Team files are shared from here too. The web uses
// openPdf.web.ts.

import { Directory, File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

const folder = () => new Directory(Paths.cache, 'printouts');

function save(bytes: Uint8Array | string, filename: string): string {
  const dir = folder();
  dir.create({ idempotent: true, intermediates: true });
  const file = new File(dir, filename);
  if (file.exists) file.delete();
  file.create();
  file.write(bytes);
  return file.uri;
}

export async function printPdf(bytes: Uint8Array, filename: string): Promise<void> {
  await Print.printAsync({ uri: save(bytes, filename) });
}

export async function sharePdf(bytes: Uint8Array, filename: string): Promise<void> {
  await Sharing.shareAsync(save(bytes, filename), { mimeType: 'application/pdf', dialogTitle: filename });
}

/** Shares a team file, to save to Drive, email, or send to another phone. */
export async function shareTeamFile(text: string, filename: string): Promise<void> {
  await Sharing.shareAsync(save(text, filename), { mimeType: 'application/octet-stream', dialogTitle: filename });
}

/** At app start: clears the last printouts and team files, which hold players' names. (The web starts its printout worker here.) */
export function registerPrintouts(): void {
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch { /* the system clears the cache itself in time */ }
}

// Only the web screens call these two.
export function openPdfTab(): (bytes: Uint8Array, filename: string) => void {
  return () => { throw new Error('Use printPdf'); };
}
export function downloadPdf(_bytes: Uint8Array, _filename: string): void {
  throw new Error('Use sharePdf');
}
