const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod } = require('@expo/config-plugins');

// Expo infers each native error code from its exception's simple class name,
// such as ERR_BARCODE_SCANNING_CANCELLED. Release builds minify with R8, which
// renames those classes (ERR_TZ) and strips the InnerClasses attribute that
// simple names of nested classes need (ERR_CAMERA_EXCEPTIONS$_...).
const RULE = [
  '-keepattributes InnerClasses',
  '-keepnames class * extends expo.modules.kotlin.exception.CodedException',
].join('\n');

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
