import { createApp } from './app.js';
import { pool } from './database/pool.js';

const PORT = Number(process.env.PORT ?? 3000);
const server = createApp();

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}/`);
});

let isShuttingDown = false;

const shutdown = (signal: string) => {
  if (isShuttingDown) return;

  isShuttingDown = true;
  console.log(`${signal} received. Shutting down...`);

  server.close(async (error) => {
    if (error) {
      console.error('Error closing HTTP server:', error);
      process.exitCode = 1;
    }

    try {
      await pool.end();
      console.log('Database pool closed.');
    } catch (dbError) {
      console.error('Error closing database pool:', dbError);
      process.exitCode = 1;
    }
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
