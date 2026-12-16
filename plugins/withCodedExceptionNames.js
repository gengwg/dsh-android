const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod } = require('@expo/config-plugins');

// Expo infers each native error code from its exception's class name, such as
// ERR_BARCODE_SCANNING_FAILED. Release builds minify with R8, which renames
// those classes, so JS would see codes like ERR_TZ instead. Nested classes still
// gain an outer-class prefix; qrScanner.ts normalizes that.
const RULE = '-keepnames class * extends expo.modules.kotlin.exception.CodedException';

module.exports = function withCodedExceptionNames(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const file = path.join(
        modConfig.modRequest.projectRoot,
        'android/app/proguard-rules.pro',
      );
      const source = fs.readFileSync(file, 'utf8');
      if (!source.includes(RULE)) {
        fs.writeFileSync(file, `${source.trimEnd()}\n\n${RULE}\n`);
      }
      return modConfig;
    },
  ]);
};
