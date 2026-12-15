import http from 'node:http';
import path from 'node:path';
import { DATA_DIR, FRONTEND_DIR } from './backend/src/config.js';
import { createPublicHandler } from './backend/src/public/publicServer.js';

const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || '0.0.0.0';
const dataDir = path.resolve(process.env.PUBLIC_DATA_DIR || path.join(DATA_DIR, 'public'));
const authDbPath = path.join(dataDir, 'auth.db');
const usersDir = path.join(dataDir, 'users');

const handler = createPublicHandler({
  authDbPath,
  usersDir,
  frontendDir: FRONTEND_DIR,
});

const server = http.createServer(handler);

server.listen(port, host, () => {
  console.log(`Deutsch Lesebuch AI 公网版已启动: http://${host}:${port}`);
  console.log(`账号数据库: ${authDbPath}`);
  console.log(`用户学习数据库目录: ${usersDir}`);
  console.log('AI Key: 由每个用户在自己的浏览器设置中提供，服务器不保存。');
});

function shutdown(signal) {
  console.log(`收到 ${signal}，正在关闭公网版服务...`);
  server.close(() => {
    handler.close?.();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
