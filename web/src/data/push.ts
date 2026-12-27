// Notifications are Android's (push.android.ts) and the iPhone app's. The web
// sends none and shows none.

export function usePush(_userId: string | null | undefined): void {}
export async function askForPush(): Promise<void> {}
export async function forgetPush(): Promise<void> {}
