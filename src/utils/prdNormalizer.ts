const LEGACY_PLACEHOLDER_PATTERNS: RegExp[] = [
  /^#\s*(?:PRD:\s*)?Dokumen Baru\s*$/gim,
  /^Mulai tulis atau gunakan tombol \*\*Buat PRD Baru \(AI\)\*\*\.\s*$/gim,
  /^_Menghubungi [^\n]+_\s*$/gim,
  /^_Model sedang melakukan penalaran[^\n]*_\s*$/gim,
];

/**
 * Removes redundant leading "PRD:" / "BRD:" prefixes (including repeated or bolded prefixes) from titles.
 */
export function stripPrdPrefix(title: string): string {
  const trimmed = title.trim();
  const unwrapped = trimmed.replace(/^\*\*(.+)\*\*$/, '$1').trim();
  return unwrapped.replace(/^(?:\*\*\s*)?(?:(?:PRD|BRD)\s*:\s*(?:\*\*\s*)?)+/i, '').trim();
}

const MINOR_TITLE_WORDS = new Set([
  'dan',
  'atau',
  'di',
  'ke',
  'dari',
  'untuk',
  'yang',
  'pada',
  'dengan',
  'dalam',
  'sebagai',
  'and',
  'or',
  'of',
  'for',
  'in',
  'to',
  'on',
  'at',
  'by',
  'the',
  'a',
  'an',
  'with',
]);

/**
 * Capitalizes the first alphabetic character of a live input string without disturbing
 * the rest of the user's typing or existing casing.
 */
export function capitalizeFirstChar(value: string): string {
  if (!value) return value;
  const idx = value.search(/\p{L}/u);
  if (idx === -1) return value;
  const first = value[idx];
  const upper = first.toLocaleUpperCase();
  if (first === upper) return value;
  return value.slice(0, idx) + upper + value.slice(idx + 1);
}

/**
 * Formats a document/prompt title so the title and major words start with uppercase letters
 * while preserving existing acronyms (API, UMKM, SaaS) and camelCase brands (TaskFlow).
 */
export function formatPrdTitle(rawTitle: string): string {
  const clean = stripPrdPrefix(rawTitle).replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const words = clean.split(' ');
  let forceNextCap = true;

  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      const endsWithDelimiter = /[:\-/—–]$/.test(word);
      const isMinor =
        index > 0 && !forceNextCap && MINOR_TITLE_WORDS.has(lower);

      const formatted = isMinor ? word : capitalizeFirstChar(word);
      forceNextCap = endsWithDelimiter;
      return formatted;
    })
    .join(' ');
}

/**
 * Ensures the Markdown document always contains a top-level `# <Title>` heading at line 1.
 * If an H1 already exists, its title is formatted cleanly; otherwise `# <fallbackTitle>` is prepended.
 */
export function ensureDocumentTitleHeading(
  markdown: string,
  fallbackTitle: string,
): string {
  const trimmedBody = markdown.trim();
  const formattedFallback = formatPrdTitle(fallbackTitle);

  if (!trimmedBody) {
    return formattedFallback ? `# ${formattedFallback}` : '';
  }

  const lines = trimmedBody.split(/\r?\n/);
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const h1Match = lines[i].match(/^#\s+(.+)$/);
    if (h1Match?.[1]) {
      const cleanH1 = formatPrdTitle(h1Match[1].replace(/\*\*/g, ''));
      if (cleanH1) {
        lines[i] = `# ${cleanH1}`;
      }
      return lines.join('\n');
    }
  }

  if (!formattedFallback) return trimmedBody;
  return `# ${formattedFallback}\n\n${trimmedBody}`;
}

/**
 * Updates the existing H1 heading in Markdown when the user edits the document title bar,
 * or prepends `# <nextTitle>` if the document has content without an H1 heading.
 */
export function syncDocumentTitleInMarkdown(
  markdown: string,
  nextTitle: string,
): string {
  const cleanTitle = stripPrdPrefix(nextTitle).trim();
  if (!cleanTitle) return markdown;
  if (!markdown.trim()) return `# ${cleanTitle}`;

  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^#\s+/.test(lines[i])) {
      lines[i] = `# ${cleanTitle}`;
      return lines.join('\n');
    }
  }

  return `# ${cleanTitle}\n\n${markdown.trimStart()}`;
}

const CHATBOT_OPENER_REGEX =
  /^(?:(?:tentu|baik|oke|siap)[,!.\s][^\n]*|berikut(?:\s+adalah)?\s+[^\n]*prd[^\n]*|(?:sure|certainly|of course)[,!.\s][^\n]*|here\s+is\s+(?:the|a|your)\s+[^\n]*)\s*\n+/i;

const CHATBOT_CLOSER_REGEX =
  /\n+(?:semoga\s+(?:dokumen\s+)?(?:prd\s+)?ini\s+membantu[^\n]*|silakan\s+beri\s*tahu\s+jika\s+anda\s+ingin[^\n]*|apakah\s+anda\s+ingin\s+saya\s+menambahkan[^\n]*|i\s+hope\s+this\s+helps[^\n]*|let\s+me\s+know\s+if\s+you(?:'d|\s+would)\s+like[^\n]*)\s*$/i;

/**
 * Checks whether a document's content is empty or only contains legacy UI placeholder text.
 */
export function isPlaceholderOrEmptyContent(content: string): boolean {
  const cleaned = stripPlaceholderAndChatResidue(content).trim();
  return cleaned.length === 0;
}

/**
 * Removes legacy placeholder text, streaming status lines, and chatbot greetings/closers.
 */
export function stripPlaceholderAndChatResidue(raw: string): string {
  if (!raw) return '';

  let working = raw.replace(/\r\n/g, '\n');

  for (const pattern of LEGACY_PLACEHOLDER_PATTERNS) {
    working = working.replace(pattern, '');
  }

  // Remove orphaned leading horizontal rules left behind when placeholder stub had "---" appended
  working = working.replace(/^\s*(?:---\s*\n+)+/, '');

  // Remove chatbot conversational run-up before the first Markdown heading
  const firstHeadingMatch = working.match(/^#{1,2}\s+/m);
  if (firstHeadingMatch && typeof firstHeadingMatch.index === 'number' && firstHeadingMatch.index > 0) {
    const beforeHeading = working.slice(0, firstHeadingMatch.index).trim();
    if (CHATBOT_OPENER_REGEX.test(`${beforeHeading}\n`)) {
      working = working.slice(firstHeadingMatch.index);
    }
  } else {
    working = working.replace(CHATBOT_OPENER_REGEX, '');
  }

  // Remove trailing chatbot sign-offs
  working = working.replace(CHATBOT_CLOSER_REGEX, '');

  // Collapse 3+ consecutive blank lines into at most 2 newlines
  working = working.replace(/\n{3,}/g, '\n\n');

  return working.trim();
}

/**
 * Counts how many top-level `## ` sections exist outside fenced code blocks.
 */
export function countH2Sections(markdown: string): number {
  if (!markdown) return 0;
  const withoutFences = markdown.replace(/```[\s\S]*?(```|$)/g, '');
  const matches = withoutFences.match(/^##\s+.+$/gm);
  return matches ? matches.length : 0;
}

/**
 * Converts any legacy fenced diagram code blocks (from older saved documents or external imports)
 * into clean, readable numbered text steps so the entire project stays strictly text-based.
 */
export function convertLegacyDiagramBlockToText(rawBlock: string): string {
  const lines = rawBlock
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return '';

  const participantAliases = new Map<string, string>();
  const textSteps: string[] = [];

  // Pre-scan sequence participants if present: `participant ID as Label`
  for (const line of lines) {
    const partMatch = line.match(/^participant\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i);
    if (partMatch?.[1]) {
      participantAliases.set(
        partMatch[1],
        (partMatch[2] ?? partMatch[1]).replace(/["*`]/g, '').trim(),
      );
    }
  }

  // Pre-scan node labels if flowchart-like: `NodeId["Label"]` / `NodeId{"Label"}` / `NodeId(["Label"])`
  const nodeLabels = new Map<string, string>();
  const nodeDefRegex =
    /\b([A-Za-z_][A-Za-z0-9_-]*)(?:\[\(|\(\[|\[\[|\{\{|\[|\{|\()"?([^"\])}+]+)"?(?:\)\]|\]\)|\]\]|\}\}|\]|\}|\))/g;
  for (const line of lines) {
    if (/^subgraph\b/i.test(line)) continue;
    for (const m of line.matchAll(nodeDefRegex)) {
      if (m[1] && m[2]) {
        nodeLabels.set(m[1], m[2].replace(/<br\s*\/?>/gi, ' - ').replace(/[*`"]/g, '').trim());
      }
    }
  }

  const resolveActorOrNode = (id: string): string =>
    participantAliases.get(id) ?? nodeLabels.get(id) ?? id;

  for (const line of lines) {
    if (
      /^(?:flowchart|graph|sequenceDiagram|stateDiagram|erDiagram|classDiagram|subgraph|end|direction|classDef|class|style|linkStyle)\b/i.test(
        line,
      ) ||
      /^participant\b/i.test(line) ||
      line.startsWith('%%')
    ) {
      continue;
    }

    // Sequence interaction: `ActorA->>ActorB: Action` or `ActorA-->>ActorB: Action`
    const seqMatch = line.match(
      /^([A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*)\s*-+>+x?\s*([A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*)\s*:\s*(.+)$/,
    );
    if (seqMatch?.[1] && seqMatch[2] && seqMatch[3]) {
      const from = resolveActorOrNode(seqMatch[1]);
      const to = resolveActorOrNode(seqMatch[2]);
      const msg = seqMatch[3].replace(/<br\s*\/?>/gi, ' ').replace(/;$/, '').trim();
      textSteps.push(`**${from} ke ${to}**: ${msg}.`);
      continue;
    }

    // Directed transition: `A -->|"Condition"| B` or `A --> B`
    const strippedLine = line.replace(nodeDefRegex, '$1');
    const edgeMatch = strippedLine.match(
      /^([A-Za-z_][A-Za-z0-9_-]*)\s*(?:-->|-\.->|==>|--)\s*(?:\|"?([^"|]+)"?\|\s*)?([A-Za-z_][A-Za-z0-9_-]*)/,
    );
    if (edgeMatch?.[1] && edgeMatch[3]) {
      const from = resolveActorOrNode(edgeMatch[1]);
      const cond = edgeMatch[2]?.trim();
      const to = resolveActorOrNode(edgeMatch[3]);
      if (cond) {
        textSteps.push(`**${from}** (apabila *${cond}*) berlanjut ke tahap **${to}**.`);
      } else {
        textSteps.push(`**${from}** berlanjut ke tahap **${to}**.`);
      }
    }
  }

  if (textSteps.length === 0) {
    return '';
  }

  return textSteps.map((step, idx) => `${idx + 1}. ${step}`).join('\n');
}

/**
 * Strips any existing numeric/roman/label prefix from a heading title so it can be numbered cleanly.
 */
function stripHeadingNumberPrefix(headingText: string): {
  cleanText: string;
  hadNumber: boolean;
} {
  const trimmed = headingText.trim();

  const sectionWordMatch = trimmed.match(
    /^(?:bagian|bab|section)\s+\d+(?:\.\d+)*\s*[:.)\-–—]\s*(.+)$/i,
  );
  if (sectionWordMatch?.[1]) {
    return { cleanText: sectionWordMatch[1].trim(), hadNumber: true };
  }

  const numericMatch = trimmed.match(/^(\d+(?:\.\d+)*)[.)]?\s+(.+)$/);
  if (numericMatch?.[2]) {
    return { cleanText: numericMatch[2].trim(), hadNumber: true };
  }

  const romanMatch = trimmed.match(/^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)[.)]\s+(.+)$/);
  if (romanMatch?.[1]) {
    return { cleanText: romanMatch[1].trim(), hadNumber: true };
  }

  return { cleanText: trimmed, hadNumber: false };
}

const LEGACY_DIAGRAM_FENCE_REGEX =
  /```[ \t]*(?:flowchart|sequenceDiagram|erDiagram|stateDiagram|classDiagram|[mM]ermaid)[ \t]*\n([\s\S]*?)```/g;

/**
 * Normalizes PRD Markdown:
 * 1. Removes leftover placeholder/chatbot slop and em-dash padding in headings
 * 2. Converts any legacy visual diagram fences into clean numbered text steps
 * 3. Enforces sequential `## 1.`, `## 2.`, ... section numbering and matching `### N.1`, `### N.2` sub-numbering
 * 4. Fixes broken/repeated ordered list numbering (`1.`, `1.`, `1.` or skipped numbers) outside code blocks
 */
export function normalizePrdMarkdown(
  rawMarkdown: string,
  options?: { isStreaming?: boolean },
): string {
  if (!rawMarkdown) return '';

  const isStreaming = Boolean(options?.isStreaming);
  let cleaned = stripPlaceholderAndChatResidue(rawMarkdown);
  if (!cleaned) return '';

  if (!isStreaming) {
    cleaned = cleaned.replace(LEGACY_DIAGRAM_FENCE_REGEX, (_full, inner: string) =>
      convertLegacyDiagramBlockToText(inner),
    );
  }

  const lines = cleaned.split('\n');

  let inFenceScan = false;
  let h2Total = 0;
  let h2WithNumbers = 0;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFenceScan = !inFenceScan;
      continue;
    }
    if (inFenceScan) continue;
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2?.[1]) {
      h2Total += 1;
      if (stripHeadingNumberPrefix(h2[1]).hadNumber) {
        h2WithNumbers += 1;
      }
    }
  }

  const shouldNumberH2 = h2Total >= 2 || h2WithNumbers >= 1;

  let inFence = false;
  let currentH2Index = 0;
  let currentH3Index = 0;
  let currentH4Index = 0;

  const listCounters = new Map<number, number>();
  const resetAllListCounters = () => {
    listCounters.clear();
  };

  const normalizedLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      normalizedLines.push(line);
      continue;
    }

    if (inFence) {
      normalizedLines.push(line);
      continue;
    }

    const isLastStreamingLine = isStreaming && i === lines.length - 1;

    // H1 Document Title
    const h1Match = line.match(/^#\s+(.+)$/);
    if (h1Match?.[1]) {
      resetAllListCounters();
      if (isLastStreamingLine) {
        if (/^(?:\*\*\s*)?PRD\s*:/i.test(h1Match[1].trim())) {
          const partialTitle = h1Match[1].replace(
            /^\s*(?:\*\*\s*)?(?:PRD\s*:\s*(?:\*\*\s*)?)+/i,
            '',
          );
          normalizedLines.push(partialTitle ? `# ${partialTitle}` : '# ');
        } else {
          normalizedLines.push(line);
        }
        continue;
      }
      const cleanTitle = formatPrdTitle(
        stripPrdPrefix(h1Match[1]).replace(/\s*[—–]\s*/g, ': ').trim(),
      );
      if (cleanTitle) {
        normalizedLines.push(`# ${cleanTitle}`);
      }
      continue;
    }

    // H2 Top-Level Section
    const h2Match = line.match(/^##\s+(.+)$/);
    if (h2Match?.[1]) {
      resetAllListCounters();
      currentH2Index += 1;
      currentH3Index = 0;
      currentH4Index = 0;

      if (isLastStreamingLine && h2Match[1].trim().length < 4) {
        normalizedLines.push(line);
        continue;
      }

      const { cleanText } = stripHeadingNumberPrefix(h2Match[1]);
      const tidyText = cleanText.replace(/\s*[—–]\s*/g, ' - ');
      if (shouldNumberH2 && tidyText) {
        normalizedLines.push(`## ${currentH2Index}. ${tidyText}`);
      } else {
        normalizedLines.push(`## ${tidyText}`);
      }
      continue;
    }

    // H3 Sub-Section
    const h3Match = line.match(/^###\s+(.+)$/);
    if (h3Match?.[1]) {
      resetAllListCounters();
      currentH4Index = 0;

      if (isLastStreamingLine && h3Match[1].trim().length < 4) {
        normalizedLines.push(line);
        continue;
      }

      const { cleanText, hadNumber } = stripHeadingNumberPrefix(h3Match[1]);
      const tidyText = cleanText.replace(/\s*[—–]\s*/g, ' - ');
      if ((hadNumber || currentH3Index > 0) && currentH2Index > 0 && tidyText) {
        currentH3Index += 1;
        normalizedLines.push(`### ${currentH2Index}.${currentH3Index} ${tidyText}`);
      } else {
        normalizedLines.push(`### ${tidyText}`);
      }
      continue;
    }

    // H4 Sub-Sub-Section
    const h4Match = line.match(/^####\s+(.+)$/);
    if (h4Match?.[1]) {
      resetAllListCounters();

      if (isLastStreamingLine && h4Match[1].trim().length < 4) {
        normalizedLines.push(line);
        continue;
      }

      const { cleanText, hadNumber } = stripHeadingNumberPrefix(h4Match[1]);
      const tidyText = cleanText.replace(/\s*[—–]\s*/g, ' - ');
      if (hadNumber && currentH2Index > 0 && currentH3Index > 0 && tidyText) {
        currentH4Index += 1;
        normalizedLines.push(
          `#### ${currentH2Index}.${currentH3Index}.${currentH4Index} ${tidyText}`,
        );
      } else {
        normalizedLines.push(`#### ${tidyText}`);
      }
      continue;
    }

    // Ordered list item
    const orderedMatch = line.match(/^(\s*)(\d+)\.\s+(.+)$/);
    if (orderedMatch) {
      const indentStr = orderedMatch[1] ?? '';
      const indentLen = indentStr.replace(/\t/g, '  ').length;
      const itemBody = orderedMatch[3];

      for (const key of Array.from(listCounters.keys())) {
        if (key > indentLen) {
          listCounters.delete(key);
        }
      }

      const nextNum = (listCounters.get(indentLen) ?? 0) + 1;
      listCounters.set(indentLen, nextNum);
      normalizedLines.push(`${indentStr}${nextNum}. ${itemBody}`);
      continue;
    }

    if (
      line.trim() === '' ||
      /^\s+[-*+]\s+/.test(line) ||
      (listCounters.size > 0 && /^\s{2,}\S/.test(line))
    ) {
      normalizedLines.push(line);
      continue;
    }

    resetAllListCounters();
    normalizedLines.push(line);
  }

  return normalizedLines.join('\n').trim();
}

interface ParsedH2Block {
  rawHeading: string;
  explicitNum: number | null;
  cleanTitle: string;
  body: string;
}

interface ParsedH3Block {
  rawHeading: string;
  parentNum: number | null;
  subNum: number | null;
  cleanTitle: string;
  body: string;
}

function parseH2HeadingMeta(headingLine: string): {
  explicitNum: number | null;
  cleanTitle: string;
} {
  const raw = headingLine.replace(/^##\s+/, '').trim();
  const numMatch = raw.match(/^(?:(?:bab|bagian|section)\s+)?(\d+)(?:[.):\-\s]+)(.+)$/i);
  if (numMatch?.[1] && numMatch[2]) {
    return {
      explicitNum: Number(numMatch[1]),
      cleanTitle: numMatch[2].trim(),
    };
  }
  const { cleanText } = stripHeadingNumberPrefix(raw);
  return {
    explicitNum: null,
    cleanTitle: cleanText,
  };
}

function parseH3HeadingMeta(headingLine: string): {
  parentNum: number | null;
  subNum: number | null;
  cleanTitle: string;
} {
  const raw = headingLine.replace(/^###\s+/, '').trim();
  const dotted = raw.match(/^(\d+)\.(\d+)[.):\-\s]*(.+)$/);
  if (dotted?.[1] && dotted[2] && dotted[3]) {
    return {
      parentNum: Number(dotted[1]),
      subNum: Number(dotted[2]),
      cleanTitle: dotted[3].trim(),
    };
  }
  const { cleanText } = stripHeadingNumberPrefix(raw);
  return {
    parentNum: null,
    subNum: null,
    cleanTitle: cleanText,
  };
}

function splitMarkdownByH2(markdown: string): {
  preamble: string;
  sections: ParsedH2Block[];
} {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const preambleLines: string[] = [];
  const sections: ParsedH2Block[] = [];

  let inFence = false;
  let current: ParsedH2Block | null = null;
  let bodyLines: string[] = [];

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    }

    if (!inFence && /^##\s+/.test(line)) {
      if (current) {
        current.body = bodyLines.join('\n').trim();
        sections.push(current);
      }
      const meta = parseH2HeadingMeta(line.trim());
      current = {
        rawHeading: line.trim(),
        explicitNum: meta.explicitNum,
        cleanTitle: meta.cleanTitle,
        body: '',
      };
      bodyLines = [];
      continue;
    }

    if (current) {
      bodyLines.push(line);
    } else {
      preambleLines.push(line);
    }
  }

  if (current) {
    current.body = bodyLines.join('\n').trim();
    sections.push(current);
  }

  return {
    preamble: preambleLines.join('\n').trim(),
    sections,
  };
}

function splitBodyByH3(sectionBody: string): {
  intro: string;
  subBlocks: ParsedH3Block[];
} {
  const lines = sectionBody.replace(/\r\n/g, '\n').split('\n');
  const introLines: string[] = [];
  const subBlocks: ParsedH3Block[] = [];

  let inFence = false;
  let current: ParsedH3Block | null = null;
  let bodyLines: string[] = [];

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    }

    if (!inFence && /^###\s+/.test(line)) {
      if (current) {
        current.body = bodyLines.join('\n').trim();
        subBlocks.push(current);
      }
      const meta = parseH3HeadingMeta(line.trim());
      current = {
        rawHeading: line.trim(),
        parentNum: meta.parentNum,
        subNum: meta.subNum,
        cleanTitle: meta.cleanTitle,
        body: '',
      };
      bodyLines = [];
      continue;
    }

    if (current) {
      bodyLines.push(line);
    } else {
      introLines.push(line);
    }
  }

  if (current) {
    current.body = bodyLines.join('\n').trim();
    subBlocks.push(current);
  }

  return {
    intro: introLines.join('\n').trim(),
    subBlocks,
  };
}

function tokenizeHeadingForMatch(title: string): Set<string> {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/gi, ' ')
    .match(/[a-z0-9]{3,}/g);
  const stop = new Set(['dan', 'and', 'serta', 'untuk', 'pada', 'the', 'for', 'with']);
  const tokens = new Set<string>();
  for (const w of words ?? []) {
    if (!stop.has(w)) tokens.add(w);
  }
  return tokens;
}

function computeHeadingSimilarity(titleA: string, titleB: string): number {
  const setA = tokenizeHeadingForMatch(titleA);
  const setB = tokenizeHeadingForMatch(titleB);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection += 1;
  }
  const union = new Set([...setA, ...setB]).size;
  return union > 0 ? intersection / union : 0;
}

function stripOmissionPlaceholderLines(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let inFence = false;
  const kept: string[] = [];

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      kept.push(line);
      continue;
    }
    if (!inFence) {
      const trimmed = line.trim();
      if (
        /^\[?\s*(?:bab|bagian|section)\s+lain(?:nya)?\s+(?:tetap\s+sama|tidak\s+berubah)[^\]]*\]?$/i.test(
          trimmed,
        ) ||
        /^\(\s*(?:bab|bagian|section)\s+lain(?:nya)?\s+tetap\s+sama[^)]*\)$/i.test(trimmed) ||
        trimmed === '...'
      ) {
        continue;
      }
    }
    kept.push(line);
  }

  return kept.join('\n').trim();
}

/**
 * Surgically merges a partial AI correction (`mode === 'correct'`) into `baseContent`
 * so ONLY the targeted H2 section(s), H3 sub-section(s), or H1 product title are updated,
 * leaving every other section in `baseContent` 100% intact.
 */
export function applyPartialPrdCorrection(
  baseContent: string,
  incomingPatch: string,
  options?: { isStreaming?: boolean },
): string {
  const cleanedPatch = stripOmissionPlaceholderLines(
    stripPlaceholderAndChatResidue(incomingPatch),
  );
  if (!cleanedPatch) {
    return normalizePrdMarkdown(baseContent, options);
  }

  const { preamble: basePreamble, sections: baseSections } = splitMarkdownByH2(baseContent);
  if (baseSections.length === 0) {
    return normalizePrdMarkdown(cleanedPatch, options);
  }

  const { preamble: patchPreamble, sections: patchSections } = splitMarkdownByH2(cleanedPatch);
  const updatedSections: ParsedH2Block[] = baseSections.map((s) => ({ ...s }));
  let nextPreamble = basePreamble;

  // Update `# Title` inside preamble ONLY if patch explicitly emitted a new `# Title`
  const incomingH1Match = patchPreamble.match(/^#\s+(.+)$/m);
  if (incomingH1Match?.[1]) {
    const newH1Line = `# ${stripPrdPrefix(incomingH1Match[1]).trim()}`;
    if (/^#\s+.+$/m.test(nextPreamble)) {
      nextPreamble = nextPreamble.replace(/^#\s+.+$/m, newH1Line);
    } else {
      nextPreamble = nextPreamble ? `${newH1Line}\n\n${nextPreamble}` : newH1Line;
    }
  }

  // Case A: LLM returned only `### ` sub-section(s) (or `# Title` only) without `## ` parent heading
  if (patchSections.length === 0) {
    const { subBlocks: incomingSubBlocks } = splitBodyByH3(cleanedPatch);
    if (incomingSubBlocks.length > 0) {
      for (const patchSub of incomingSubBlocks) {
        let targetSecIdx = -1;
        if (
          patchSub.parentNum !== null &&
          patchSub.parentNum >= 1 &&
          patchSub.parentNum <= updatedSections.length
        ) {
          targetSecIdx = patchSub.parentNum - 1;
        } else {
          // Search across all sections for matching H3 sub-heading title
          let bestScore = 0;
          for (let sIdx = 0; sIdx < updatedSections.length; sIdx++) {
            const { subBlocks } = splitBodyByH3(updatedSections[sIdx].body);
            for (const existingSub of subBlocks) {
              const sim = computeHeadingSimilarity(patchSub.cleanTitle, existingSub.cleanTitle);
              if (sim > bestScore) {
                bestScore = sim;
                targetSecIdx = sIdx;
              }
            }
          }
        }

        if (targetSecIdx !== -1) {
          const parentSec = updatedSections[targetSecIdx];
          const { intro, subBlocks } = splitBodyByH3(parentSec.body);
          let targetSubIdx = -1;

          if (
            patchSub.subNum !== null &&
            patchSub.subNum >= 1 &&
            patchSub.subNum <= subBlocks.length
          ) {
            targetSubIdx = patchSub.subNum - 1;
          } else {
            let bestSubSim = 0;
            subBlocks.forEach((existingSub, idx) => {
              const sim = computeHeadingSimilarity(patchSub.cleanTitle, existingSub.cleanTitle);
              if (sim > bestSubSim) {
                bestSubSim = sim;
                targetSubIdx = idx;
              }
            });
            if (bestSubSim < 0.35) targetSubIdx = -1;
          }

          if (targetSubIdx !== -1) {
            subBlocks[targetSubIdx] = patchSub;
          } else {
            subBlocks.push(patchSub);
          }

          const rebuiltSubText = subBlocks
            .map((sb) => (sb.body ? `${sb.rawHeading}\n${sb.body}` : sb.rawHeading))
            .join('\n\n');
          parentSec.body = [intro, rebuiltSubText].filter(Boolean).join('\n\n');
        }
      }
    }

    const assembled = [
      nextPreamble,
      ...updatedSections.map((s) => (s.body ? `${s.rawHeading}\n${s.body}` : s.rawHeading)),
    ]
      .filter(Boolean)
      .join('\n\n');
    return normalizePrdMarkdown(assembled, options);
  }

  // Case B: LLM returned 1 or more targeted `## ` sections
  for (const patchSec of patchSections) {
    let bestTitleIdx = -1;
    let bestTitleScore = 0;

    updatedSections.forEach((existing, idx) => {
      const sim = computeHeadingSimilarity(patchSec.cleanTitle, existing.cleanTitle);
      if (sim > bestTitleScore) {
        bestTitleScore = sim;
        bestTitleIdx = idx;
      }
    });

    let targetIdx = -1;
    if (
      patchSec.explicitNum !== null &&
      patchSec.explicitNum >= 1 &&
      patchSec.explicitNum <= updatedSections.length
    ) {
      const numIdx = patchSec.explicitNum - 1;
      const numTitleSim = computeHeadingSimilarity(
        patchSec.cleanTitle,
        updatedSections[numIdx].cleanTitle,
      );
      // Protect against a model accidentally numbering a single non-first section as `## 1. <Other Section Title>`
      if (
        patchSections.length < updatedSections.length &&
        numTitleSim === 0 &&
        bestTitleIdx !== -1 &&
        bestTitleIdx !== numIdx &&
        bestTitleScore >= 0.5
      ) {
        targetIdx = bestTitleIdx;
      } else {
        targetIdx = numIdx;
      }
    } else if (bestTitleIdx !== -1 && bestTitleScore >= 0.4) {
      targetIdx = bestTitleIdx;
    }

    if (targetIdx !== -1) {
      updatedSections[targetIdx] = { ...patchSec };
    } else {
      updatedSections.push({ ...patchSec });
    }
  }

  const reassembled = [
    nextPreamble,
    ...updatedSections.map((s) => (s.body ? `${s.rawHeading}\n${s.body}` : s.rawHeading)),
  ]
    .filter(Boolean)
    .join('\n\n');

  return normalizePrdMarkdown(reassembled, options);
}
