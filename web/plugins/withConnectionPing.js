// Android: notice when the connection to the server has died.
//
// The app keeps one HTTP/2 connection open and sends every request down it.
// When the signal drops, that connection can be left dead but still open, and
// the next requests join it and time out, so the app stays "Offline" after the
// signal is back. Pinging it means an unanswered ping closes it, and the next
// request opens a new one. React Native has no setting for this, so it's added
// to MainApplication, before anything makes a request.

const { AndroidConfig, CodeGenerator, withMainApplication } = require('expo/config-plugins');

/** A dead connection is dropped within twice this. */
const SECONDS = 10;

module.exports = function withConnectionPing(config) {
  return withMainApplication(config, (mod) => {
    if (mod.modResults.language !== 'kt') throw new Error('withConnectionPing expects a Kotlin MainApplication.');
    const src = AndroidConfig.CodeMod.addImports(mod.modResults.contents, [
      'com.facebook.react.modules.network.OkHttpClientFactory',
      'com.facebook.react.modules.network.OkHttpClientProvider',
      'java.util.concurrent.TimeUnit',
    ], false);
    // Throws when the line it goes after is gone, so an Expo update can't drop it unnoticed.
    mod.modResults.contents = CodeGenerator.mergeContents({
      src, tag: 'connection-ping', comment: '    //', anchor: /super\.onCreate\(\)/, offset: 1,
      newSrc: [
        '    OkHttpClientProvider.setOkHttpClientFactory(OkHttpClientFactory {',
        `      OkHttpClientProvider.createClientBuilder(this).pingInterval(${SECONDS}, TimeUnit.SECONDS).build()`,
        '    })',
      ].join('\n'),
    }).contents;
    return mod;
  });
};
