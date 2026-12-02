import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';

const EXPECTED_EXTENSION_ID = 'lamnnmppfjplhgghinjhkjiacbfbdikh';

function extensionIdFromPublicKey(base64PublicKey: string): string {
  const digest = createHash('sha256')
    .update(Buffer.from(base64PublicKey, 'base64'))
    .digest('hex');
  return Array.from(digest.slice(0, 32), hexDigit =>
    String.fromCharCode('a'.charCodeAt(0) + parseInt(hexDigit, 16)),
  ).join('');
}

describe('manifest', () => {
  const manifest = JSON.parse(readFileSync('src/manifest.json', 'utf8'));

  it.skipIf(manifest.key === undefined)(
    'pins the extension ID that the MAL redirect URL is registered for',
    () => {
      expect(extensionIdFromPublicKey(manifest.key)).toBe(
        EXPECTED_EXTENSION_ID,
      );
    },
  );

  it('asks for no Crunchyroll host permission and no cookie access', () => {
    const granted = [...manifest.permissions, ...manifest.host_permissions];
    expect(
      granted.filter(entry => /crunchyroll|cookies|webRequest/.test(entry)),
    ).toEqual([]);
  });
});
