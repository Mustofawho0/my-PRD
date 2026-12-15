import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAiStatus } from './_lib/aiServer.js';

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  handleAiStatus(req, res, process.env);
}
