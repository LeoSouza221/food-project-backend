import { createServer } from 'node:http';
import { routes } from './routes/index.js';

export const createApp = () => {
  return createServer(async (req, res) => {
    try {
      await routes(req, res);
    } catch (error) {
      console.error('Unhandled request error:', error);

      if (!res.headersSent) {
        res.writeHead(500, {
          'Content-Type': 'application/json',
        });

        res.end(
          JSON.stringify({
            error: 'Internal Server Error',
          }),
        );
      } else {
        res.destroy();
      }
    }
  });
};
