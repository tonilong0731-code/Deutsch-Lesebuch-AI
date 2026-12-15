/**
 * German NLP utilities:
 * - Paragraph & sentence tokenization with offsets
 * - Separable verb prefix reconstruction within clauses/sentences
 * - Morphological matching to dictionary lemmas
 * - German gender suffix rule hints
 * - Heuristic compound noun decomposition
 */

export const SEPARABLE_PREFIXES = new Set([
  'ab', 'an', 'auf', 'aus', 'bei', 'ein', 'fest', 'her', 'hin',
  'los', 'mit', 'nach', 'nieder', 'vor', 'weg', 'weiter', 'wieder',
  'zu', 'zurück', 'zusammen', 'da', 'dar', 'durch', 'um', 'unter', 'über',
]);

export const GENDER_SUFFIX_RULES = [
  { pattern: /(ung|heit|keit|schaft|tion|sion|tät|ik|enz|anz|ur|ei)$/i, gender: 'die', rule: '以 -ung / -heit / -keit / -schaft / -tion / -tät 等后缀结尾的名词几乎 100% 为阴性 (die)' },
  { pattern: /(chen|lein|ment|um|tum|nis)$/i, gender: 'das', rule: '以 -chen / -lein（小称）以及 -ment / -um 结尾的名词通常为中性 (das)' },
  { pattern: /(ling|ismus|ig|ich|or|ist|ant|ent|er)$/i, gender: 'der', rule: '以 -ling / -ismus / -ist 以及多数表人/工具的 -er 结尾名词通常为阳性 (der)' },
  { pattern: /^ge/i, gender: 'das', rule: '以 Ge- 开头的集合名词（如 das Gebäude / das Gespräch）多数为中性 (das)' },
];

export function getGenderRuleHint(lemma, actualGender) {
  if (!lemma || !actualGender) return null;
  for (const item of GENDER_SUFFIX_RULES) {
    if (item.pattern.test(lemma) && item.gender === actualGender) {
      return item.rule;
    }
  }
  return `建议连同定冠词「${actualGender} ${lemma}」作为整体音义块记忆`;
}

/**
 * Splits German text into sentences while preserving order.
 */
export function splitSentences(text) {
  if (!text) return [];
  const raw = text.match(/[^.!?]+(?:[.!?]+|$)/g) || [text];
  return raw.map((s) => s.trim()).filter(Boolean);
}

/**
 * Tokenizes a German paragraph into word and punctuation tokens with sentence indices.
 * Keeps German letters including ä ö ü ß and hyphens inside words.
 */
export function tokenizeParagraph(text) {
  const tokens = [];
  const sentences = splitSentences(text);
  let globalIdx = 0;

  sentences.forEach((sentence, sIdx) => {
    const regex = /([A-Za-zÄÖÜäöüß]+(?:-[A-Za-zÄÖÜäöüß]+)*)|([0-9]+)|([^\sA-Za-zÄÖÜäöüß0-9]+)|(\s+)/g;
    let match;
    while ((match = regex.exec(sentence)) !== null) {
      const [full, word, num, punct, space] = match;
      if (space) {
        tokens.push({ idx: globalIdx++, text: full, is_space: true, is_word: false, sentence_idx: sIdx });
      } else if (word) {
        tokens.push({
          idx: globalIdx++,
          text: word,
          lower: word.toLowerCase(),
          is_space: false,
          is_word: true,
          is_capitalized: /^[A-ZÄÖÜ]/.test(word),
          sentence_idx: sIdx,
          sentence_text: sentence,
        });
      } else {
        tokens.push({
          idx: globalIdx++,
          text: num || punct,
          is_space: false,
          is_word: false,
          sentence_idx: sIdx,
          sentence_text: sentence,
        });
      }
    }
    if (sIdx < sentences.length - 1) {
      tokens.push({ idx: globalIdx++, text: ' ', is_space: true, is_word: false, sentence_idx: sIdx });
    }
  });

  return tokens;
}

/**
 * Builds an in-memory lookup index from vocab_dictionary rows for fast matching.
 */
export function buildVocabIndex(dictRows) {
  const byLowerLemma = new Map();
  const byInflectedForm = new Map();
  const separableByStem = new Map();
  const nounEntries = new Map();

  for (const row of dictRows) {
    const lower = row.lemma.toLowerCase();
    if (!byLowerLemma.has(lower)) {
      byLowerLemma.set(lower, []);
    }
    byLowerLemma.get(lower).push(row);

    if (row.pos === 'N' && row.gender) {
      nounEntries.set(lower, row);
    }
    if (row.is_separable && row.separable_prefix && row.separable_stem) {
      const stemKey = row.separable_stem.toLowerCase();
      if (!separableByStem.has(stemKey)) separableByStem.set(stemKey, []);
      separableByStem.get(stemKey).push(row);
    }

    // Index irregular verb forms from plural_or_forms (e.g. "zieht ein | zog ein | ist eingezogen")
    if (row.pos === 'V' && row.plural_or_forms) {
      const segments = String(row.plural_or_forms).split('|');
      for (const seg of segments) {
        const words = seg.trim().split(/\s+/).filter(Boolean);
        // Strip auxiliary hat/ist if present
        const filtered = words.filter((w) => w !== 'hat' && w !== 'ist');
        if (filtered.length === 1) {
          const formKey = filtered[0].toLowerCase();
          if (!byInflectedForm.has(formKey)) byInflectedForm.set(formKey, row);
        } else if (filtered.length === 2 && row.is_separable) {
          // e.g. ["zieht", "ein"] or ["zog", "ein"] -> index stem "zieht"/"zog" for separable matching
          const stemForm = filtered[0].toLowerCase();
          if (!separableByStem.has(stemForm)) separableByStem.set(stemForm, []);
          separableByStem.get(stemForm).push(row);
        }
      }
    }
  }

  return { byLowerLemma, byInflectedForm, separableByStem, nounEntries };
}

/**
 * Generates candidate base stems for simple German inflections (nouns, verbs, adjectives).
 */
export function generateStemCandidates(word) {
  const lower = word.toLowerCase();
  const candidates = new Set([lower]);

  // Common adjective/noun/verb inflectional suffixes
  const suffixes = ['en', 'em', 'er', 'es', 'e', 'st', 'te', 'ten', 'tet', 't', 'n', 's'];
  for (const suf of suffixes) {
    if (lower.length > suf.length + 2 && lower.endsWith(suf)) {
      const stem = lower.slice(0, -suf.length);
      candidates.add(stem);
      candidates.add(`${stem}en`);
      candidates.add(`${stem}n`);
    }
  }

  // Past participle ge- ... -t / ge- ... -en (e.g. gemacht -> machen, aufgestanden -> aufstehen)
  if (lower.startsWith('ge') && lower.length > 5) {
    const body = lower.slice(2);
    if (body.endsWith('t')) candidates.add(`${body.slice(0, -1)}en`);
    if (body.endsWith('en')) candidates.add(body);
  }

  // Separable past participle like eingezogen / aufgestanden / zurückgegeben
  for (const prefix of SEPARABLE_PREFIXES) {
    if (lower.startsWith(`${prefix}ge`) && lower.length > prefix.length + 4) {
      const body = lower.slice(prefix.length + 2);
      if (body.endsWith('t')) candidates.add(`${prefix}${body.slice(0, -1)}en`);
      if (body.endsWith('en')) candidates.add(`${prefix}${body}`);
    }
  }

  // Umlaut normalization for plurals (Häuser -> Haus, Bücher -> Buch)
  const deumlaut = (s) => s.replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u');
  for (const c of Array.from(candidates)) {
    candidates.add(deumlaut(c));
  }

  return Array.from(candidates);
}

/**
 * Attempts to match a word token in a sentence to a dictionary entry,
 * including separable verb prefix detection inside the same sentence.
 */
export function matchTokenToDictionary(token, sentenceTokens, vocabIndex) {
  if (!token?.is_word) return null;

  // 0. Exact irregular/inflected form match (e.g. eingezogen, aufgestanden, ging)
  const exactInflected = vocabIndex.byInflectedForm?.get(token.lower);
  if (exactInflected) {
    return { entry: exactInflected, partnerIdx: null };
  }

  // 1. Direct or morphological match
  const candidates = generateStemCandidates(token.text);
  for (const cand of candidates) {
    const entries = vocabIndex.byLowerLemma.get(cand);
    if (entries && entries.length > 0) {
      // Prefer Noun when capitalized (except sentence start), else first match
      const nounMatch = entries.find((e) => e.pos === 'N');
      if (token.is_capitalized && nounMatch) return { entry: nounMatch, partnerIdx: null };
      return { entry: entries[0], partnerIdx: null };
    }
  }

  // 2. Separable verb detection: verb stem earlier + prefix later in sentence
  const wordTokens = sentenceTokens.filter((t) => t.is_word);
  const myPosInSent = wordTokens.findIndex((t) => t.idx === token.idx);

  // If this token is a separable prefix near clause end, look backward for stem
  if (SEPARABLE_PREFIXES.has(token.lower) && myPosInSent > 0) {
    for (let i = myPosInSent - 1; i >= 0; i--) {
      const prev = wordTokens[i];
      // Check irregular separable stems (e.g. "zog" + "ein", "stand" + "auf")
      const directSepHits = vocabIndex.separableByStem.get(prev.lower);
      if (directSepHits?.length) {
        const hit = directSepHits.find((e) => e.separable_prefix === token.lower);
        if (hit) return { entry: hit, partnerIdx: prev.idx };
      }
      const stemCands = generateStemCandidates(prev.text);
      for (const sc of stemCands) {
        const combined = `${token.lower}${sc}`;
        const hits = vocabIndex.byLowerLemma.get(combined);
        if (hits?.length) {
          const verbHit = hits.find((h) => h.pos === 'V') || hits[0];
          return { entry: verbHit, partnerIdx: prev.idx };
        }
      }
    }
  }

  // If this token could be the conjugated stem of a separable verb, look forward for prefix
  for (const sc of candidates) {
    const sepCandidates = vocabIndex.separableByStem.get(sc);
    if (sepCandidates?.length) {
      for (let i = myPosInSent + 1; i < wordTokens.length; i++) {
        const nextTok = wordTokens[i];
        const hit = sepCandidates.find((entry) => entry.separable_prefix === nextTok.lower);
        if (hit) {
          return { entry: hit, partnerIdx: nextTok.idx };
        }
      }
    }
  }

  return null;
}

/**
 * Heuristic German compound noun splitter using known nouns in dictionary.
 * Example: "Krankenhaus" -> ["kranken", "Haus (das)"]
 */
export function splitGermanCompound(word, nounEntriesMap) {
  if (!word || word.length < 7) return null;
  const lower = word.toLowerCase();
  const connectors = ['', 's', 'es', 'n', 'en', 'er', 'e'];

  // Try splitting from right so the rightmost head noun is at least 3 chars
  for (let splitAt = 3; splitAt <= lower.length - 3; splitAt++) {
    const right = lower.slice(splitAt);
    const rightEntry = nounEntriesMap.get(right);
    if (!rightEntry) continue;

    const leftRaw = lower.slice(0, splitAt);
    for (const conn of connectors) {
      if (conn && !leftRaw.endsWith(conn)) continue;
      const leftClean = conn ? leftRaw.slice(0, -conn.length) : leftRaw;
      if (leftClean.length < 3) continue;
      return {
        left: leftClean,
        connector: conn,
        right: rightEntry.lemma,
        rightGender: rightEntry.gender,
        rightMeaning: rightEntry.meaning_zh,
        explanation: `复合词拆分：${leftClean}${conn ? ` + (${conn})` : ''} + ${rightEntry.gender || ''} ${rightEntry.lemma}（${rightEntry.meaning_zh}）→ 复合名词词性由最后一个词决定 (${rightEntry.gender || '未知'})`,
      };
    }
  }
  return null;
}

/**
 * Annotates an article's paragraphs with token arrays and links target/known vocab + separable partners.
 */
export function annotateArticleParagraphs(paragraphs, vocabInContextMap, vocabIndex, userStateMap) {
  // Build surface overrides from DeepSeek's vocab_in_context
  const contextBySurface = new Map();
  for (const [lemmaId, info] of Object.entries(vocabInContextMap || {})) {
    const surfaces = Array.isArray(info.surface_forms_used) ? info.surface_forms_used : [];
    for (const sf of surfaces) {
      for (const part of String(sf).split(/\s+/)) {
        const clean = part.replace(/^[^A-Za-zÄÖÜäöüß]+|[^A-Za-zÄÖÜäöüß]+$/g, '').toLowerCase();
        if (clean && clean !== '...') {
          contextBySurface.set(clean, { lemmaId, info });
        }
      }
    }
  }

  return paragraphs.map((p) => {
    const tokens = tokenizeParagraph(p.text_de || '');
    const bySentence = new Map();
    for (const tok of tokens) {
      if (!bySentence.has(tok.sentence_idx)) bySentence.set(tok.sentence_idx, []);
      bySentence.get(tok.sentence_idx).push(tok);
    }

    const enriched = tokens.map((tok) => {
      if (!tok.is_word) return tok;
      const sentTokens = bySentence.get(tok.sentence_idx) || [];
      let matched = matchTokenToDictionary(tok, sentTokens, vocabIndex);
      let lemmaId = matched?.entry?.lemma_id || null;
      let partnerIdx = matched?.partnerIdx ?? null;

      // Fallback to DeepSeek's explicit surface mapping
      if (!lemmaId && contextBySurface.has(tok.lower)) {
        lemmaId = contextBySurface.get(tok.lower).lemmaId;
      }

      const dictEntry = lemmaId ? (matched?.entry || findEntryById(vocabIndex, lemmaId)) : null;
      const userState = lemmaId ? userStateMap.get(lemmaId) : null;
      const ctxInfo = lemmaId ? vocabInContextMap?.[lemmaId] : null;

      return {
        ...tok,
        lemma_id: lemmaId,
        partner_idx: partnerIdx,
        pos: dictEntry?.pos || ctxInfo?.pos || null,
        gender: dictEntry?.gender || ctxInfo?.gender || null,
        is_target: Boolean(ctxInfo),
        is_new_target: Boolean(ctxInfo?.is_new_word),
        fsrs_state: userState?.fsrs_state ?? null,
        familiarity: userState ? computeFamiliarityBucket(userState) : 0,
      };
    });

    return {
      id: p.id,
      speaker: p.speaker || null,
      text_de: p.text_de,
      text_zh: p.text_zh || '',
      tokens: enriched,
    };
  });
}

function findEntryById(vocabIndex, lemmaId) {
  const [lemma] = String(lemmaId).split('::');
  const entries = vocabIndex.byLowerLemma.get(lemma.toLowerCase()) || [];
  return entries.find((e) => e.lemma_id === lemmaId) || entries[0] || null;
}

function computeFamiliarityBucket(userState) {
  if (userState.fsrs_state === 0) return 1;
  if (userState.fsrs_state === 3 || userState.lapses >= 2) return 2;
  const s = Number(userState.fsrs_stability || 0);
  if (s < 3) return 2;
  if (s < 10) return 3;
  if (s < 25) return 4;
  return 5;
}
