import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { domainLabel, textTypeLabel } from './contentPlanner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.join(__dirname, 'data', 'klexikonArticles.json');

let cached = null;

function load() {
  if (cached) return cached;
  const raw = fs.readFileSync(DATA_FILE, 'utf-8');
  const parsed = JSON.parse(raw);
  cached = {
    meta: parsed._meta || {},
    articles: Array.isArray(parsed.articles) ? parsed.articles : [],
  };
  return cached;
}

export function listKlexikonCatalog({ domain = '' } = {}) {
  const { articles } = load();
  return articles
    .filter((article) => !domain || article.domain === domain)
    .map((article) => {
      const compactText = String(article.text_de || '').replace(/\s+/g, ' ').trim();
      return {
        key: article.key,
        title_de: article.title_de,
        title_zh: article.title_zh,
        domain: article.domain,
        domain_label: domainLabel(article.domain),
        text_type: article.text_type || 'sachtext',
        text_type_label: textTypeLabel(article.text_type || 'sachtext'),
        level_hint: article.level_hint,
        word_count: article.word_count,
        excerpt: compactText.length > 190 ? `${compactText.slice(0, 187)}…` : compactText,
        source: article.source,
        license: article.license,
        attribution: article.attribution,
        source_url: article.source_url,
      };
    });
}

export function getKlexikonArticle(key) {
  const { articles } = load();
  const article = articles.find((a) => a.key === key);
  return article ? { ...article } : null;
}

export function getKlexikonMeta() {
  return load().meta;
}

export function splitArticleParagraphs(text) {
  const cleaned = String(text || '').replace(/\r/g, '').trim();
  if (!cleaned) return [];
  return cleaned
    .split(/\n\s*\n+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}
