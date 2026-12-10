export interface ParsedReasoningOutput {
  cleanContent: string;
  reasoningContent: string;
  isThinking: boolean;
}

/**
 * Separates `<think>...</think>` blocks produced by reasoning models
 * (such as DeepSeek-R1, Qwen3, and QwQ) from the actual Markdown PRD output.
 * Also supports mid-stream unclosed `<think>` tags cleanly.
 */
export function parseReasoningStream(
  rawText: string,
  explicitReasoning = ''
): ParsedReasoningOutput {
  if (!rawText && !explicitReasoning) {
    return {
      cleanContent: '',
      reasoningContent: '',
      isThinking: false,
    };
  }

  const reasoningParts: string[] = [];
  if (explicitReasoning.trim()) {
    reasoningParts.push(explicitReasoning.trim());
  }

  let working = rawText;
  let isThinking = false;

  // Extract all closed <think>...</think> blocks
  const closedThinkRegex = /<think>([\s\S]*?)<\/think>/gi;
  working = working.replace(closedThinkRegex, (_match, inner: string) => {
    if (inner && inner.trim()) {
      reasoningParts.push(inner.trim());
    }
    return '';
  });

  // Check if there is still an unclosed <think> block currently streaming
  const openIdx = working.toLowerCase().indexOf('<think>');
  if (openIdx !== -1) {
    isThinking = true;
    const partialThought = working.slice(openIdx + '<think>'.length).trim();
    if (partialThought) {
      reasoningParts.push(partialThought);
    }
    working = working.slice(0, openIdx);
  }

  return {
    cleanContent: working.replace(/^\s+/, ''),
    reasoningContent: reasoningParts.join('\n\n'),
    isThinking,
  };
}
