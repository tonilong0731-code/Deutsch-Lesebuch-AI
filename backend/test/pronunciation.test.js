import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../src/db.js';
import {
  createPronunciationService,
  extractAudioCandidates,
  normalizePronunciationTerm,
} from '../src/pronunciation.js';

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return data; },
  };
}

function createMockFetch(log) {
  return async (url) => {
    log.push(url);
    if (url.includes('de.wiktionary.org')) {
      return jsonResponse({
        parse: {
          title: 'Hund',
          wikitext: [
            '== Hund ({{Sprache|Deutsch}}) ==',
            '{{Audio|De-Hund.ogg|Hund}}',
            '{{Audio|De-Hund2.ogg}}',
            '{{Audio|De-at-Hund.ogg|spr=at}}',
            '{{Audio|De-der Hund bellt laut.ogg|Audio}}',
          ].join('\n'),
        },
      });
    }
    if (url.includes('commons.wikimedia.org')) {
      return jsonResponse({
        query: {
          pages: [
            {
              title: 'File:De-Hund.ogg',
              videoinfo: [{
                url: 'https://upload.wikimedia.org/wikipedia/commons/a/aa/De-Hund.ogg?utm_source=commons',
                mime: 'application/ogg',
                derivatives: [
                  { type: 'audio/mpeg', src: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/aa/De-Hund.ogg/De-Hund.ogg.mp3' },
                ],
                extmetadata: {
                  LicenseShortName: { value: 'CC BY-SA 3.0' },
                  LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/3.0/' },
                  Artist: { value: '<a href="/wiki/User:Kampy">Kampy</a>' },
                  Credit: { value: 'Own work' },
                },
              }],
            },
          ],
        },
      });
    }
    throw new Error(`Unexpected URL ${url}`);
  };
}

test('audio candidate extraction ranks standard pronunciation above regional and example sentences', () => {
  const candidates = extractAudioCandidates(`
    {{Audio|De-Hund.ogg|Hund}}
    {{Audio|De-Hund2.ogg}}
    {{Audio|De-at-Hund.ogg|spr=at}}
    {{Audio|De-der Hund bellt laut.ogg|Audio}}
  `, 'Hund');
  assert.equal(candidates[0], 'De-Hund.ogg');
  assert.ok(candidates.includes('De-Hund2.ogg'));
  assert.ok(!candidates.includes('De-der Hund bellt laut.ogg'));
  assert.equal(normalizePronunciationTerm('  Hund\u200b  '), 'Hund');
});

test('pronunciation lookup resolves MP3 derivative, attribution and caches the result', async () => {
  const db = createDatabase(':memory:');
  const calls = [];
  const service = createPronunciationService({
    db,
    fetchImpl: createMockFetch(calls),
    minRequestIntervalMs: 0,
  });
  const result = await service.lookup('Hund');
  assert.equal(result.available, true);
  assert.equal(result.audio_url, 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/aa/De-Hund.ogg/De-Hund.ogg.mp3');
  assert.equal(result.mime, 'audio/mpeg');
  assert.equal(result.license, 'CC BY-SA 3.0');
  assert.equal(result.artist, 'Kampy');
  assert.equal(result.file_page_url, 'https://commons.wikimedia.org/wiki/File:De-Hund.ogg');
  assert.match(result.source_url, /de\.wiktionary\.org\/wiki\/Hund/);
  assert.equal(result.cached, false);

  const callsAfterFirst = calls.length;
  const second = await service.lookup('Hund');
  assert.equal(second.cached, true);
  assert.equal(second.audio_url, result.audio_url);
  assert.equal(calls.length, callsAfterFirst);
  assert.ok(service.getCached('Hund').available);
  db.close();
});

test('missing entries are negatively cached and network errors are not cached', async () => {
  const db = createDatabase(':memory:');
  const calls = [];
  let fail = false;
  const service = createPronunciationService({
    db,
    fetchImpl: async (url) => {
      calls.push(url);
      if (fail) throw new Error('network down');
      if (url.includes('de.wiktionary.org')) return jsonResponse({ error: { code: 'missingtitle' } });
      return jsonResponse({ query: { pages: [{ title: 'File:De-Unbekannt.ogg', missing: true }] } });
    },
    minRequestIntervalMs: 0,
  });
  const missing = await service.lookup('Unbekannt');
  assert.equal(missing.available, false);
  assert.equal(missing.reason, 'not_found');
  const callsAfterMissing = calls.length;
  const cachedMissing = await service.lookup('Unbekannt');
  assert.equal(cachedMissing.cached, true);
  assert.equal(cachedMissing.available, false);
  assert.equal(calls.length, callsAfterMissing);

  fail = true;
  const failed = await service.lookup('AnderesWort');
  assert.equal(failed.available, false);
  assert.equal(failed.reason, 'network_error');
  const callsAfterFailure = calls.length;
  fail = false;
  const retried = await service.lookup('AnderesWort');
  assert.equal(retried.available, false);
  assert.equal(retried.cached, undefined);
  assert.ok(calls.length > callsAfterFailure);
  db.close();
});
