/**
 * Release builds refuse plain HTTP. This allows it only to the emulator's host and to this device,
 * so the demo server in docker compose works; any other server must use HTTPS.
 */
const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">10.0.2.2</domain>
    <domain includeSubdomains="false">127.0.0.1</domain>
    <domain includeSubdomains="false">localhost</domain>
  </domain-config>
</network-security-config>
`;

module.exports = (config) =>
  withAndroidManifest(
    withDangerousMod(config, [
      'android',
      async (mod) => {
        const folder = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res/xml');
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, 'network_security_config.xml'), CONFIG);
        return mod;
      },
    ]),
    (mod) => {
      mod.modResults.manifest.application[0].$['android:networkSecurityConfig'] = '@xml/network_security_config';
      return mod;
    },
  );
