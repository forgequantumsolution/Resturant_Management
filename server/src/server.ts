import http from 'http';
import { env } from './config/env';
import { connectDB, disconnectDB } from './config/db';
import { logger } from './config/logger';
import { initSocket } from './core/socket';
import { startJobs } from './core/jobs';
import { createApp } from './app';

async function main() {
  await connectDB();
  const server = http.createServer(createApp());
  initSocket(server);
  startJobs();
  server.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT} (docs: /api/docs)`));

  const shutdown = async (sig: string) => {
    logger.info(`${sig} received, shutting down`);
    server.close();
    await disconnectDB();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
