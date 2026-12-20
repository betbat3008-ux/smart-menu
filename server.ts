import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSmartMenuServer } from './src/server/app.ts';
import { logInfo } from './src/server/logger.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const runtime = createSmartMenuServer();
  const { app, httpServer, config } = runtime;

  if (config.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing');
      }
    });
  }

  httpServer.listen(config.port, '0.0.0.0', () => {
    logInfo('server_started', {
      port: config.port,
      nodeEnv: config.nodeEnv,
      dbPath: config.dbPath,
      uploadsDir: config.uploadsDir,
    });
    console.log(`Smart Menu listening on http://localhost:${config.port}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logInfo('server_shutdown_started', { signal });
    const forceExit = setTimeout(() => {
      process.exit(1);
    }, 10_000);
    forceExit.unref();
    runtime
      .close()
      .then(() => {
        clearTimeout(forceExit);
        process.exit(0);
      })
      .catch((err) => {
        console.error('Error during graceful shutdown:', err);
        clearTimeout(forceExit);
        process.exit(1);
      });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start Smart Menu server:', err);
  process.exit(1);
});
