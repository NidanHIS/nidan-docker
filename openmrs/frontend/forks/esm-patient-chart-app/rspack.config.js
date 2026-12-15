// Nidan fork build. Same as upstream (openmrs default rspack config) except:
//  - no type-check plugin (the framework ships TS sources that fail stand-alone checks);
//  - @openmrs/esm-patient-common-lib is compiled from node_modules (in the upstream
//    monorepo it is a workspace package, so the loader's node_modules exclude skips it);
//  - hashed chunk names, so browsers never mix old and new chunks after a redeploy.
const base = require('openmrs/default-rspack-config');
module.exports = (env, argv) => {
  const cfg = typeof base === 'function' ? base(env, argv) : base;
  cfg.plugins = (cfg.plugins || []).filter((p) => !/TsChecker/i.test(p?.constructor?.name ?? ''));
  const swc = cfg.module.rules.find((r) => String(r.test).includes('tsx'));
  if (swc) swc.exclude = /node_modules\/(?!@openmrs\/esm-patient-common-lib)/;
  // Inter font files (@fontsource/inter)
  cfg.module.rules.push({ test: /\.woff2?$/, type: 'asset/resource' });
  cfg.output = { ...cfg.output, chunkFilename: '[name].[contenthash:8].js' };
  return cfg;
};
