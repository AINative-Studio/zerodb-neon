/**
 * Guards the hooks endpoint path — Refs #2.
 *
 * `HOOKS_ENDPOINT` pointed at `/api/v1/zerodb/hooks`, which does not exist, so
 * every hook registration this package attempted failed. The real route is
 * `/api/v1/hooks/`.
 *
 * The reason this shipped is worth recording, because probing led two sibling
 * packages to the wrong answer and a reverted merge:
 *
 *   POST /api/v1/zerodb/hooks          -> 405  Method Not Allowed
 *   POST /api/v1/zerodb/zzz-nope-ctl   -> 405  Method Not Allowed   <- cannot exist
 *   POST /api/v1/hooks/                -> 401  No authentication credentials
 *   POST /api/v1/zzz-nope-ctl          -> 404  Not found
 *
 * Anything under `/api/v1/zerodb/` answers 405 regardless, so a 405 there is
 * not evidence of a route. The 401 is the real signal: the path resolved to a
 * handler that then demanded auth. The OpenAPI schema agrees — it lists
 * `/api/v1/hooks` and `/api/v1/hooks/{hook_id}`, and no `hooks` path under any
 * `zerodb` prefix.
 *
 * In `zerodb-firebase` and `zerodb-functions-js` the original `/api/v1/hooks`
 * 404 was misread as a wrong PREFIX, changed to `/api/v1/zerodb/hooks` on the
 * strength of that meaningless 405, merged, and reverted. The prefix was always
 * correct; only a trailing slash was missing.
 *
 * Why the slash form specifically: AINative-Studio/core#11346 makes the server
 * answer both spellings with the slashless form canonical, and that is live on
 * staging (401 on both) but NOT yet promoted to production, where
 * `/api/v1/hooks` still returns 404. `/api/v1/hooks/` works on both today and
 * keeps working after #11346 promotes.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// index.cjs is `main` and index.js is `module`, so both are shipped entry
// points and both have to agree — they have drifted before.
const BUILDS = ['index.js', 'index.cjs'];

function source(file) {
  // Strip comment lines so this file's own narrative — which deliberately
  // names the wrong path above — cannot satisfy or trip the assertions.
  return readFileSync(join(root, file), 'utf8')
    .split('\n')
    .filter((line) => {
      const t = line.trimStart();
      return !t.startsWith('*') && !t.startsWith('/*') && !t.startsWith('//');
    })
    .join('\n');
}

describe('hooks endpoint path', () => {
  for (const file of BUILDS) {
    test(`${file} does not use the nonexistent /api/v1/zerodb/hooks`, () => {
      assert.doesNotMatch(
        source(file),
        /\/api\/v1\/zerodb\/hooks/,
        `${file} points at /api/v1/zerodb/hooks, which does not exist — a ` +
          `nonsense sibling under /api/v1/zerodb/ returns the identical 405`,
      );
    });

    test(`${file} uses the real /api/v1/hooks/ route`, () => {
      assert.match(
        source(file),
        /\/api\/v1\/hooks\//,
        `${file} does not declare /api/v1/hooks/ — the only hooks path that ` +
          `resolves on both production and staging`,
      );
    });

    test(`${file} does not build a doubled slash for per-hook paths`, () => {
      // The constant carries a trailing slash, so appending "/" + id again
      // would yield /api/v1/hooks//{id}.
      assert.doesNotMatch(
        source(file),
        /\/api\/v1\/hooks\/\//,
        `${file} would request /api/v1/hooks//{id}`,
      );
    });
  }

  test('both builds agree on the hooks path', () => {
    const paths = BUILDS.map((f) => {
      const m = source(f).match(/\/api\/v1\/[a-z/]*hooks\/?/);
      return m && m[0];
    });
    assert.equal(
      paths[0],
      paths[1],
      `index.js and index.cjs disagree: ${JSON.stringify(paths)}`,
    );
    assert.equal(paths[0], '/api/v1/hooks/');
  });
});
