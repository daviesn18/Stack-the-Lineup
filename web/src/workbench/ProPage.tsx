// Android: /pro is a page of the website, so the app just opens as usual.

import { Redirect } from 'expo-router';

export function ProPage() {
  return <Redirect href="/" />;
}
