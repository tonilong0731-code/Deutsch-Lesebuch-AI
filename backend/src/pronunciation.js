/**
 * Human-recorded German pronunciation lookup.
 *
 * Source of truth:
 * 1. German Wiktionary (de.wiktionary.org) wikitext for pronunciation templates.
 * 2. Wikimedia Commons file metadata (MP3 derivative preferred when available).
 *
 * Results (including "not found") are cached in SQLite. Network failures are
 * never cached so the next click can retry.
 */

const WIKTIONARY_API = 'https://de.wiktionary.org/w/api.php';
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const AUDIO_TEMPLATE_RE = /\{\{\s*(?:audio|Audio|Hörbeispiel|Hoerbeispiel)\s*\|([^{}]*)\}\}/g;
const AUDIO_EXT_RE = /\.(ogg|oga|wav|mp3|flac|opus)$/i;

export const DEFAULT_PRONUNCIATION_USER_AGENT = 'DeutschLesebuchAI/0.1 (http://127.0.0.1:3456; local study app)';

export function normalizePronunciationTerm(term) {
  const normalized = String(term ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\u00ad\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized || normalized.length > 80) return '';
  return normalized;
}

function stripInvisible(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f\u00ad\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    .trim();
}

function normalizeFileName(value) {
  return stripInvisible(value)
    .replace(/^File:/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function capitalizeFirst(value) {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function candidateTitles(term) {
  const titles = [term];
  const cap = capitalizeFirst(term);
  if (!titles.includes(cap)) titles.push(cap);
  return titles;
}

/**
 * Extract and rank pronunciation candidates from German Wiktionary wikitext.
 * Exported for unit tests.
 */
export function extractAudioCandidates(wikitext, term = '') {
  const results = [];
  let match;
  let index = 0;
  AUDIO_TEMPLATE_RE.lastIndex = 0;
  while ((match = AUDIO_TEMPLATE_RE.exec(String(wikitext || ''))) !== null) {
    const args = match[1].split('|').map((arg) => arg.trim());
    let fileArg = args[0] || '';
    if (!AUDIO_EXT_RE.test(stripInvisible(fileArg))) {
      const fileLike = args.find((arg) => AUDIO_EXT_RE.test(stripInvisible(arg)));
      if (fileLike) fileArg = fileLike;
    }
    fileArg = fileArg.replace(/^\s*1\s*=\s*/, '');
    const fileName = normalizeFileName(fileArg);
    if (!AUDIO_EXT_RE.test(fileName)) {
      index += 1;
      continue;
    }

    const lowerName = fileName.toLowerCase();
    const base = lowerName.replace(/\.[^.]+$/, '');
    const normalizedTerm = String(term || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const regional = /(^de-(at|ch|de)-)|(^bar-)|(^gsw-)/i.test(lowerName)
      || args.some((arg) => /^spr\s*=/i.test(arg));
    const strippedDe = base.startsWith('de-') ? base.slice(3) : base;
    const termWords = normalizedTerm.split(/\s+/).filter(Boolean).length;
    const fileWords = strippedDe.split(/\s+/).filter(Boolean).length;
    if (fileWords > termWords + 1) {
      index += 1;
      continue;
    }

    let score = 0;
    if (strippedDe === normalizedTerm) score += 120;
    else if (strippedDe.replace(/\d+$/, '') === normalizedTerm) score += 110;
    else if (normalizedTerm && strippedDe.includes(normalizedTerm)) score += 40;
    if (lowerName.startsWith('de-')) score += 30;
    if (regional) score -= 120;
    score -= index * 0.5;

    results.push({ fileName, score, index });
    index += 1;
  }
  results.sort((a, b) => b.score - a.score || a.index - b.index);
  const seen = new Set();
  return results
    .filter((item) => {
      const key = item.fileName.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(({ fileName }) => fileName);
}

function guessedCommonsCandidates(term) {
  const cap = capitalizeFirst(term);
  const names = [];
  for (const base of [term, cap]) {
    names.push(`De-${base}.ogg`, `De-${base}.wav`, `De-${base}.mp3`, `${base}.ogg`);
  }
  return Array.from(new Set(names)).slice(0, 8);
}

function cleanMetadata(value) {
  return String(value ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTrackingParams(url) {
  try {
    const parsed = new URL(url);
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (key.startsWith('utm_')) parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return String(url || '');
  }
}

function commonsFilePageUrl(fileName) {
  return `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(fileName.replace(/ /g, '_'))}`;
}

function findBestCommonsPage(candidates, pages) {
  const pagesByTitle = new Map();
  for (const page of pages || []) {
    const normalizedTitle = normalizeFileName(String(page?.title || '')).toLowerCase();
    pagesByTitle.set(normalizedTitle, page);
  }
  for (const candidate of candidates) {
    const page = pagesByTitle.get(normalizeFileName(candidate).toLowerCase());
    if (!page) continue;
    if (page.missing === true || page.missing === '') continue;
    const info = page.videoinfo?.[0] || page.imageinfo?.[0];
    if (info?.url) return { page, info, candidate };
  }
  return null;
}

function buildPronunciationResult({ term, fileName, pageTitle, info, wiktionaryPageUrl, wiktionaryTitle }) {
  const ext = info.extmetadata || {};
  const derivatives = Array.isArray(info.derivatives) ? info.derivatives : [];
  const mp3 = derivatives.find((d) => d?.type === 'audio/mpeg' && /\.mp3($|\?)/i.test(String(d.src || '')))
    || derivatives.find((d) => /\.mp3($|\?)/i.test(String(d.src || '')));
  const audioUrl = stripTrackingParams(mp3?.src || info.url || '');
  if (!audioUrl) return null;
  const artist = cleanMetadata(ext.Artist?.value) || cleanMetadata(ext.Credit?.value) || 'Wikimedia Commons 贡献者';
  const license = cleanMetadata(ext.LicenseShortName?.value) || '';
  const licenseUrl = cleanMetadata(ext.LicenseUrl?.value) || '';
  const credit = cleanMetadata(ext.Credit?.value) || '';
  return {
    available: true,
    term,
    audio_url: audioUrl,
    original_audio_url: stripTrackingParams(info.url || '') || null,
    mime: mp3 ? 'audio/mpeg' : (info.mime || ''),
    source: wiktionaryTitle ? 'de.wiktionary.org / Wikimedia Commons' : 'Wikimedia Commons',
    source_url: wiktionaryPageUrl || '',
    file_page_url: pageTitle ? commonsFilePageUrl(normalizeFileName(pageTitle)) : commonsFilePageUrl(fileName),
    file_title: pageTitle || fileName,
    license,
    license_url: licenseUrl,
    artist,
    credit,
  };
}

function mapRowToResult(row) {
  if (!row) return null;
  const available = row.status === 'found' && Boolean(row.audio_url);
  const result = {
    available,
    term: row.term,
    audio_url: row.audio_url || null,
    original_audio_url: row.original_audio_url || null,
    mime: row.mime || null,
    source: row.source || '',
    source_url: row.source_url || '',
    file_page_url: row.file_page_url || '',
    license: row.license || '',
    license_url: row.license_url || '',
    artist: row.artist || '',
    credit: row.credit || '',
    cached: true,
  };
  if (!available) {
    result.reason = row.reason || 'not_found';
    result.message_zh = row.reason === 'not_found' ? '暂未找到真人录音' : '暂时无法获取真人读音';
  }
  return result;
}

export function createPronunciationService({
  db,
  fetchImpl = fetch,
  now = () => new Date(),
  timeoutMs = 8000,
  userAgent = DEFAULT_PRONUNCIATION_USER_AGENT,
  minRequestIntervalMs = 180,
} = {}) {
  const inflight = new Map();
  let lastRequestAt = 0;

  async function requestJson(url) {
    const waitMs = Math.max(0, minRequestIntervalMs - (Date.now() - lastRequestAt));
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    lastRequestAt = Date.now();
    const res = await fetchImpl(url, {
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  function cacheTtlMs(status) {
    return status === 'found' ? 180 * 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
  }

  function readCached(term) {
    const normalized = normalizePronunciationTerm(term);
    if (!normalized) return null;
    const key = normalized.toLowerCase();
    const row = db.prepare('SELECT * FROM pronunciation_cache WHERE term_key = ?').get(key);
    if (!row) return null;
    const updatedAt = Date.parse(row.updated_at || row.fetched_at || '');
    if (!Number.isFinite(updatedAt) || now().getTime() - updatedAt > cacheTtlMs(row.status)) return null;
    return mapRowToResult(row);
  }

  function writeCache(result) {
    const term = normalizePronunciationTerm(result.term);
    if (!term) return;
    const key = term.toLowerCase();
    const nowIso = now().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO pronunciation_cache (
        term_key, term, status, audio_url, original_audio_url, source, source_url,
        file_page_url, license, license_url, artist, credit, mime, reason, fetched_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      key,
      term,
      result.available ? 'found' : 'missing',
      result.audio_url || null,
      result.original_audio_url || null,
      result.source || '',
      result.source_url || '',
      result.file_page_url || '',
      result.license || '',
      result.license_url || '',
      result.artist || '',
      result.credit || '',
      result.mime || '',
      result.reason || null,
      nowIso,
      nowIso
    );
  }

  async function lookupOnWiktionary(term) {
    for (const title of candidateTitles(term)) {
      const url = `${WIKTIONARY_API}?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&format=json&formatversion=2&redirects=1`;
      const data = await requestJson(url);
      if (data?.error) {
        if (data.error.code === 'missingtitle' || data.error.code === 'nosuchpageid') continue;
        throw new Error(`Wiktionary API error: ${data.error.code || 'unknown'}`);
      }
      const pageTitle = data?.parse?.title || title;
      const pageUrl = `https://de.wiktionary.org/wiki/${encodeURIComponent(String(pageTitle).replace(/ /g, '_'))}`;
      const candidates = extractAudioCandidates(data?.parse?.wikitext || '', term);
      if (candidates.length) return { pageTitle, pageUrl, candidates };
      return { pageTitle, pageUrl, candidates: [] };
    }
    return null;
  }

  async function fetchCommonsMetadata(candidates) {
    if (!candidates.length) return null;
    const titles = candidates.map((name) => `File:${name}`).join('|');
    const url = `${COMMONS_API}?action=query&titles=${encodeURIComponent(titles)}&prop=videoinfo&viprop=url|mime|derivatives|extmetadata&format=json&formatversion=2`;
    const data = await requestJson(url);
    const pages = data?.query?.pages || [];
    return findBestCommonsPage(candidates, pages);
  }

  async function resolvePronunciation(term) {
    const wiktionary = await lookupOnWiktionary(term);
    let candidates = wiktionary?.candidates?.length
      ? wiktionary.candidates
      : guessedCommonsCandidates(term);
    let best = await fetchCommonsMetadata(candidates);
    if (!best && wiktionary?.candidates?.length) {
      // An extra direct-file guess only when the Wiktionary candidates were stale.
      best = await fetchCommonsMetadata(guessedCommonsCandidates(term));
    }
    if (!best) {
      return {
        available: false,
        term,
        reason: 'not_found',
        message_zh: '暂未找到真人录音',
      };
    }
    const result = buildPronunciationResult({
      term,
      fileName: best.candidate,
      pageTitle: best.page?.title || best.candidate,
      info: best.info,
      wiktionaryPageUrl: wiktionary?.pageUrl || '',
      wiktionaryTitle: wiktionary?.pageTitle || '',
    });
    if (!result) {
      return { available: false, term, reason: 'not_found', message_zh: '暂未找到真人录音' };
    }
    return { ...result, cached: false };
  }

  async function lookup(term) {
    const normalized = normalizePronunciationTerm(term);
    if (!normalized) {
      return { available: false, term: '', reason: 'invalid_term', message_zh: '词条为空，无法查找读音' };
    }
    const cached = readCached(normalized);
    if (cached) return cached;
    const key = normalized.toLowerCase();
    if (inflight.has(key)) return inflight.get(key);

    const promise = (async () => {
      try {
        const result = await resolvePronunciation(normalized);
        writeCache(result);
        return result;
      } catch (err) {
        if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
          return { available: false, term: normalized, reason: 'timeout', message_zh: '查找读音超时，请稍后再试' };
        }
        if (err?.status === 429) {
          return { available: false, term: normalized, reason: 'rate_limited', message_zh: '语音服务繁忙，请稍后再试' };
        }
        return { available: false, term: normalized, reason: 'network_error', message_zh: '暂时无法连接开源词典语音服务' };
      } finally {
        inflight.delete(key);
      }
    })();
    inflight.set(key, promise);
    return promise;
  }

  function getCached(term) {
    return readCached(term);
  }

  return { lookup, getCached };
}
