// Android reports a lost connection in technical terms. Coaches get this instead.

const OFFLINE = /UnknownHost|Unable to resolve host|Network request failed|fetch failed|Failed to connect|ConnectException|SocketTimeout|timed? ?out/i;

/** Plain words for a connection problem; any other error as it came. */
export const plainError = (message: string) =>
  OFFLINE.test(message) ? "You're not connected. Check your signal and try again." : message;

/** The store's message, but a lost connection in plain words. */
export function saveErrorText(message: string) {
  return plainError(message) === message ? message : "Your last change wasn't saved because the connection dropped. Make it again once you're back online.";
}
