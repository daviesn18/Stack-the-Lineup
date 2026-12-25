// Android: the printouts' fonts ship inside the app, so printing works
// without a signal. The web uses fontFile.web.ts.

import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';

const FILES: Record<string, number> = {
  'Barlow-Regular': require('../../public/fonts/Barlow-Regular.ttf'),
  'Barlow-Medium': require('../../public/fonts/Barlow-Medium.ttf'),
  'Barlow-SemiBold': require('../../public/fonts/Barlow-SemiBold.ttf'),
  'Barlow-Bold': require('../../public/fonts/Barlow-Bold.ttf'),
  'BarlowCondensed-Bold': require('../../public/fonts/BarlowCondensed-Bold.ttf'),
};

export async function readFont(name: string): Promise<ArrayBuffer> {
  const asset = await Asset.fromModule(FILES[name]).downloadAsync();
  if (!asset.localUri) throw new Error(`${name}.ttf isn't in the app`);
  return (await new File(asset.localUri).bytes()).buffer;
}
