import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '../..');
export const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
export const DATA_DIR = path.join(ROOT_DIR, 'data');

/**
 * Reads DeepSeek API key from environment variable or API.txt in workspace root.
 * Never logs or exposes the full secret.
 */
export function loadApiKey(apiFilePath = path.join(ROOT_DIR, 'API.txt')) {
  if (process.env.DEEPSEEK_API_KEY?.trim()) {
    return process.env.DEEPSEEK_API_KEY.trim();
  }
  if (!fs.existsSync(apiFilePath)) {
    return '';
  }
  const raw = fs.readFileSync(apiFilePath, 'utf-8').trim();
  if (!raw) return '';
  // Support either bare "sk-..." or "DEEPSEEK_API_KEY=sk-..."
  const match = raw.match(/(?:DEEPSEEK_API_KEY\s*=\s*)?([A-Za-z0-9._-]+)/);
  if (raw.includes('=')) {
    const [, val] = raw.split('=');
    return (val || '').trim().replace(/^["']|["']$/g, '');
  }
  return match ? raw.split(/\r?\n/)[0].trim() : '';
}

export function getConfig() {
  return {
    port: Number(process.env.PORT || 3456),
    host: process.env.HOST || '127.0.0.1',
    dbPath: process.env.DB_PATH || path.join(DATA_DIR, 'deutsch.db'),
    deepseekApiKey: loadApiKey(),
    deepseekBaseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
    deepseekModel: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
  };
}
