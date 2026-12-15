import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleGeminiGenai } from './_lib/aiServer.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleGeminiGenai(req, res, process.env);
}
