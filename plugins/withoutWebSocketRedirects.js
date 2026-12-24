const { withMainApplication } = require('@expo/config-plugins');
const { addImports } = require('@expo/config-plugins/build/android/codeMod');

// OkHttp follows a redirected WebSocket handshake and sends the Cookie header
// with it, even to another host. DSH never redirects its socket, and
// nativeTransport.ts already turns redirects off for HTTP requests.
const GUARD =
  'WebSocketModule.setCustomClientBuilder { it.followRedirects(false).followSslRedirects(false) }';
const ANCHOR = '    loadReactNative(this)\n';

module.exports = function withoutWebSocketRedirects(config) {
  return withMainApplication(config, (modConfig) => {
    const { contents } = modConfig.modResults;
    if (contents.includes(GUARD)) return modConfig;
    if (!contents.includes(ANCHOR)) {
      throw new Error('Unexpected Android MainApplication');
    }
    modConfig.modResults.contents = addImports(
      contents.replace(ANCHOR, `    ${GUARD}\n${ANCHOR}`),
      ['com.facebook.react.modules.websocket.WebSocketModule'],
      false,
    );
    return modConfig;
  });
};
