import type { ExpoConfig } from 'expo/config';

import withoutWebSocketRedirects from '../../../../plugins/withoutWebSocketRedirects';

const MAIN_APPLICATION = `package io.github.gengwg.dsh

import android.app.Application

class MainApplication : Application() {
  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
`;

type MainApplicationMod = (config: object) => Promise<{ modResults: { contents: string } }>;
type ModdedConfig = { mods: { android: { mainApplication: MainApplicationMod } } };

async function patch(contents: string): Promise<string> {
  const config: ExpoConfig = { name: 'dsh', slug: 'dsh' };
  const { mods } = withoutWebSocketRedirects(config) as unknown as ModdedConfig;
  const result = await mods.android.mainApplication({ modRequest: {}, modResults: { language: 'kt', contents } });
  return result.modResults.contents;
}

describe('WebSocket redirects', () => {
  it('are turned off before React Native loads', async () => {
    const contents = await patch(MAIN_APPLICATION);

    expect(contents).toContain('import com.facebook.react.modules.websocket.WebSocketModule');
    const guard = contents.indexOf('followRedirects(false).followSslRedirects(false)');
    expect(guard).toBeGreaterThan(contents.indexOf('super.onCreate()'));
    expect(guard).toBeLessThan(contents.indexOf('loadReactNative(this)'));
  });

  it('patches an already patched file only once', async () => {
    const once = await patch(MAIN_APPLICATION);
    expect(await patch(once)).toBe(once);
  });

  it('fails the build when the anchor is missing', async () => {
    await expect(patch('class MainApplication')).rejects.toThrow();
  });
});
