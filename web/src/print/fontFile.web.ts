// The browser fetches the printouts' fonts from public/fonts. Android reads
// the same files from the app (fontFile.ts).

export async function readFont(name: string): Promise<ArrayBuffer> {
  const res = await fetch(`/fonts/${name}.ttf`);
  if (!res.ok) throw new Error(`${name}.ttf: HTTP ${res.status}`);
  return res.arrayBuffer();
}
