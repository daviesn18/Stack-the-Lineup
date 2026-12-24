// The web's Apple and Google sign-in returns to the site's root, never here.

import { Redirect } from 'expo-router';

export const CallbackPage = () => <Redirect href="/" />;
