import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The PS4's Jellyfin account can only play the movie and TV libraries: setup-ps4-user.py turns
// every admin, deletion, download, Live TV and sharing permission off in the policy it posts.

const script = fs.readFileSync(path.resolve(import.meta.dirname, 'setup-ps4-user.py'), 'utf8');
const MUST_BE_FALSE = [
  'IsAdministrator',
  'EnableAllFolders',
  'EnableContentDeletion',
  'EnableContentDownloading',
  'EnableLiveTvAccess',
  'EnableLiveTvManagement',
  'EnablePublicSharing',
];

// The keys of the `policy.update({...})` the script posts, mapped to their raw Python values.
function policyValues(text: string): Map<string, string> {
  const m = text.match(/policy\.update\(\{([^}]*)\}\)/);
  const out = new Map<string, string>();
  if (!m) return out;
  for (const kv of m[1].matchAll(/'(\w+)'\s*:\s*([^,]+)/g)) out.set(kv[1], kv[2].trim());
  return out;
}
const notFalse = (text: string) => {
  const values = policyValues(text);
  return MUST_BE_FALSE.filter((k) => values.get(k) !== 'False');
};

test('the PS4 Jellyfin account gets no admin, deletion, download, Live TV or sharing rights', () => {
  assert.deepEqual(notFalse(script), []);
  assert.match(script, /api\('POST','\/Users\/'\+u\['Id'\]\+'\/Policy',policy\)/);
  assert.equal(policyValues(script).get('EnabledFolders'), 'ids');
  assert.match(script, /ids=\[x\['ItemId'\] for x in libs if x\.get\('CollectionType'\) in \['movies','tvshows'\]\]/);
  assert.deepEqual(notFalse(script.replace("'EnablePublicSharing':False", "'EnablePublicSharing':True")), [
    'EnablePublicSharing',
  ]);
  assert.deepEqual(notFalse(script.replace("'IsAdministrator':False,", '')), ['IsAdministrator']);
});
