// Nidan fork build. Same as upstream (openmrs default rspack config), minus the
// type-check plugin: the framework ships TS sources that fail stand-alone checks.
const base = require('openmrs/default-rspack-config');
module.exports = (env, argv) => {
  const cfg = typeof base === 'function' ? base(env, argv) : base;
  cfg.plugins = (cfg.plugins || []).filter((p) => !/TsChecker/i.test(p?.constructor?.name ?? ''));
  // Hash chunk names so browsers never mix old and new chunks after a redeploy.
  // Inter font files (@fontsource/inter)
  cfg.module.rules.push({ test: /\.woff2?$/, type: 'asset/resource' });
  cfg.output = { ...cfg.output, chunkFilename: '[name].[contenthash:8].js' };
  return cfg;
};
