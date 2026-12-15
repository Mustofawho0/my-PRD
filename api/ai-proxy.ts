import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAiProxy } from './_lib/aiServer.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleAiProxy(req, res, process.env);
}
