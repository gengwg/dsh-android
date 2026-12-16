const { withAndroidStyles } = require('@expo/config-plugins');

// The app is designed light-only. MainActivity handles uiMode changes itself,
// so a DayNight base theme keeps the dark window resolved at launch even after
// expo-system-ui asks AppCompat for light mode.
const DAY_NIGHT = 'Theme.AppCompat.DayNight.NoActionBar';
const LIGHT = 'Theme.AppCompat.Light.NoActionBar';

module.exports = function withLightTheme(config) {
  return withAndroidStyles(config, (modConfig) => {
    const appTheme = modConfig.modResults.resources.style?.find(
      (style) => style.$.name === 'AppTheme',
    );
    if (appTheme?.$.parent !== DAY_NIGHT) {
      throw new Error('Unexpected Android AppTheme parent');
    }
    appTheme.$.parent = LIGHT;
    return modConfig;
  });
};
