import http from 'node:http';
import { FRONTEND_DIR, getConfig } from './backend/src/config.js';
import { createDatabase } from './backend/src/db.js';
import { seedDatabase } from './backend/src/seedData.js';
import { DeepSeekClient } from './backend/src/deepseek.js';
import { createAppHandler } from './backend/src/app.js';

const config = getConfig();
const db = createDatabase(config.dbPath);
seedDatabase(db);

const deepseek = new DeepSeekClient({
  apiKey: config.deepseekApiKey,
  baseUrl: config.deepseekBaseUrl,
  model: config.deepseekModel,
});

const handler = createAppHandler({
  db,
  deepseek,
  frontendDir: FRONTEND_DIR,
});

const server = http.createServer(handler);

server.listen(config.port, config.host, () => {
  console.log(`Deutsch Lesebuch AI 已启动: http://${config.host}:${config.port}`);
  console.log(`DeepSeek API Key 状态: ${deepseek.hasKey() ? '已加载 (API.txt)' : '未配置'}`);
  console.log(`SQLite 数据库路径: ${config.dbPath}`);
});
