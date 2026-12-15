import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleCloudDbRequest } from './api/cloud-db';
import {
  handleAiProxy,
  handleAiStatus,
  handleGeminiGenai,
  handleGeminiModels,
} from './api/_lib/aiServer';

/**
 * Mounts the same handlers used by the Vercel Serverless Functions in /api
 * so `npm run dev` / `npm run preview` behave identically to production.
 */
function serverApiPlugin(loadedEnv: Record<string, string>): Plugin {
  const env = { ...process.env, ...loadedEnv };
  const attachMiddleware = (middlewares: {
    use: (route: string, fn: (req: IncomingMessage, res: ServerResponse) => void) => void;
  }) => {
    middlewares.use('/api/cloud-db', (req, res) => {
      void handleCloudDbRequest(req, res, env);
    });
    middlewares.use('/api/ai-status', (req, res) => {
      handleAiStatus(req, res, env);
    });
    middlewares.use('/api/gemini-models', (req, res) => {
      void handleGeminiModels(req, res, env);
    });
    middlewares.use('/api/gemini-genai', (req, res) => {
      void handleGeminiGenai(req, res, env);
    });
    middlewares.use('/api/ai-proxy', (req, res) => {
      void handleAiProxy(req, res, env);
    });
  };

  return {
    name: 'prd-studio-server-api',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react(), tailwindcss(), serverApiPlugin(env)],
    server: {
      port: 5173,
      open: false,
    },
  };
});
