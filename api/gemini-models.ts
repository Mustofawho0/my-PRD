import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleGeminiModels } from './_lib/aiServer.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleGeminiModels(req, res, process.env);
}
