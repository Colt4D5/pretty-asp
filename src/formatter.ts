import * as vscode from 'vscode';

type Cfg = {
  indentStyle: 'spaces' | 'tabs';
  indentSize: number;
  trimTrailingWhitespace: boolean;
  alignAspDelimiters: boolean;
  htmlBracketsOnNewLine: boolean;
  vbCompactElse: boolean;
};

function getConfig(formatOptions?: vscode.FormattingOptions): Cfg {
  const cfg = vscode.workspace.getConfiguration('aspFormatter');
  const c: Cfg = {
    indentStyle: cfg.get<'spaces' | 'tabs'>('indentStyle', 'tabs'),
    indentSize: cfg.get<number>('indentSize', 4),
    trimTrailingWhitespace: cfg.get<boolean>('trimTrailingWhitespace', true),
    alignAspDelimiters: cfg.get<boolean>('alignAspDelimiters', true),
    htmlBracketsOnNewLine: cfg.get<boolean>('html.bracketsOnNewLine', false),
    vbCompactElse: cfg.get<boolean>('vb.compactElse', false)
  };
  if (formatOptions) {
    c.indentStyle = formatOptions.insertSpaces ? 'spaces' : 'tabs';
    if (typeof (formatOptions as any).tabSize === 'number') {
      c.indentSize = (formatOptions as any).tabSize as number;
    }
  }
  return c;
}

function makeIndent(level: number, cfg: Cfg): string {
  if (cfg.indentStyle === 'tabs') return '\t'.repeat(level);
  return ' '.repeat(level * Math.max(1, cfg.indentSize));
}

// Normalize VBScript spacing around '=' outside quotes and before comments.
function normalizeVbSpacing(line: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = i + 1 < line.length ? line[i + 1] : '';

    // Comment start with ' (only when not in string)
    if (!inString && ch === "'") {
      // append the rest as-is
      out += line.slice(i);
      return out;
    }

    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }

    if (!inString && ch === '=') {
      // Determine previous non-space char in current output
      let j = out.length - 1;
      while (j >= 0 && (out[j] === ' ' || out[j] === '\t')) j--;
      const prev = j >= 0 ? out[j] : '';

      // If this is part of <= or >=, keep as-is (no added space between < or > and =)
      if (prev === '<' || prev === '>') {
        out += '=';
      } else {
        // ensure single space before '=' (unless at start)
        if (out.length > 0 && out[out.length - 1] !== ' ') out += ' ';
        out += '=';
        // ensure single space after '=' unless next char ends token or is a delimiter char
        if (next && next !== ' ' && next !== '=' && next !== '>' && next !== '<') {
          out += ' ';
        }
      }
      continue;
    }

    out += ch;
  }
  return out;
}

// Very lightweight ASP/HTML formatter: manages indentation of blocks and ASP delimiters.
// Note: This is a starter implementation; more rules can be added iteratively.
export function formatAsp(input: string, document: vscode.TextDocument, eolOverride?: string, formatOptions?: vscode.FormattingOptions): string {
  const cfg = getConfig(formatOptions);
  const eol = eolOverride ?? (document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n');
  const lines = input.replace(/\r\n|\r|\n/g, '\n').split('\n');

  let indent = 0;
  let inAsp = false;
  const out: string[] = [];

  // HTML helpers
  const voidTags = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  const htmlOpenTag = /^<([a-zA-Z0-9\-]+)(?=[\s>])/; // at start of trimmed line
  const htmlCloseTag = /^<\//; // at start of trimmed line
  const htmlSelfClosingEnd = /\/>\s*$/;

  // VB helpers
  const vbEndFirst = /^(?:End\s+(?:If|Sub|Function|Select|With|Class|Property)|Loop|Wend|Next)\b/i;
  const vbElseMid = /^(?:Else(?:If\b.*\bThen)?|Case\b.*)\b/i; // outdent-then-open
  const vbOpenAfter = /^(?:If\b.*\bThen\b(?!.*\bEnd If\b)|For\b|Do\b|While\b|Select\s+Case\b|Sub\b|Function\b|With\b|Class\b|Property\b)\b/i;

  for (let i = 0; i < lines.length; i++) {
    let raw = lines[i];

    // Simple trimming for EOL whitespace
    if (cfg.trimTrailingWhitespace) raw = raw.replace(/[\t ]+$/g, '');

  // Detect ASP delimiters and determine the VB code portion for analysis
  const hasAspOpenTok = /<%[\-=!]?/.test(raw);
  const hasAspCloseTok = /%>/.test(raw);
  const hasAsp = hasAspOpenTok || hasAspCloseTok || inAsp;
    const codePart = hasAsp ? raw.replace(/<%[\-=!]?/g, '').replace(/%>/g, '') : '';

    // Compute pre-close (outdent before print) and post-open (indent after print)
    let preClose = 0;
    let postOpen = 0;

  const trimmedStart = raw.trimStart();

    // HTML deltas (always consider, but avoid opening void/self-closing tags)
    if (htmlCloseTag.test(trimmedStart)) {
      preClose += 1;
    }
    const mOpen = trimmedStart.match(htmlOpenTag);
    let isVoid = false, isSelf = false, isDecl = false, isClosing = false, isHtmlOpenLine = false;
    if (mOpen) {
      const tag = mOpen[1].toLowerCase();
      isVoid = voidTags.has(tag);
      isSelf = htmlSelfClosingEnd.test(trimmedStart);
      isDecl = /^<!|^<\?/.test(trimmedStart); // comments/doctype/pi
      isClosing = htmlCloseTag.test(trimmedStart);
      isHtmlOpenLine = !isVoid && !isSelf && !isDecl && !isClosing;
      if (isHtmlOpenLine) {
        postOpen += 1;
        // If the same line also includes a closing tag, neutralize the open
        if (/<\/\s*[a-zA-Z]/.test(trimmedStart)) {
          postOpen -= 1;
        }
      }
    }

    // VB deltas (only when ASP code present on the line)
    if (hasAsp) {
      const vb = codePart.trim();
      if (vbEndFirst.test(vb)) {
        preClose += 1;
      } else if (vbElseMid.test(vb)) {
        // Else/ElseIf/Case align with the parent block
        preClose += 1; // outdent before printing
        postOpen += 1; // then open the new sibling block
      }
      if (vbOpenAfter.test(vb)) {
        postOpen += 1;
      }
    }

  const baseIndent = Math.max(0, indent - preClose);
  let lineText = raw.trimStart();

    // Optionally move closing '>' of an opening HTML tag to its own line
  if (cfg.htmlBracketsOnNewLine && isHtmlOpenLine) {
      const lastGt = lineText.lastIndexOf('>');
      const firstLt = lineText.indexOf('<');
      if (lastGt > firstLt && lastGt !== -1 && lineText[lastGt - 1] !== '/') {
    lineText = lineText.slice(0, lastGt) + eol + makeIndent(baseIndent, cfg) + '>' + lineText.slice(lastGt + 1);
      }
    }

    // Align bare ASP delimiters to the current indent (no extra characters)
    if (cfg.alignAspDelimiters) {
      const onlyDelim = lineText.trim();
      if (/^<%[!=\-]?\s*$/.test(onlyDelim) || /^%>\s*$/.test(onlyDelim)) {
        lineText = onlyDelim; // remove incidental spaces; we'll re-indent below
      }
    }

    // If we're inside ASP and the line ends with an inline %>, split it to its own line
    if (inAsp && /%>\s*$/.test(lineText) && lineText.trim() !== '%>') {
      const before = lineText.replace(/%>\s*$/, '').replace(/[ \t]+$/g, '');
      // normalize VB spacing on the code part
      const normalized = normalizeVbSpacing(before);
      out.push(makeIndent(baseIndent, cfg) + normalized);
      out.push(makeIndent(baseIndent, cfg) + '%>');
      // Update indent for next line and toggle ASP state as usual below
    } else {
      // Inside ASP blocks, keep code at base indent (no extra level), and normalize spacing
      const isDelimiterOnly = /^(?:<%[\-=!]?|%>)\s*$/.test(lineText.trim());
      const codeText = inAsp && !isDelimiterOnly ? normalizeVbSpacing(lineText) : lineText;
      const displayIndent = baseIndent; // do not add extra level inside ASP
      out.push(makeIndent(displayIndent, cfg) + codeText);
    }

  // Update indent for next line
  indent = Math.max(0, indent - preClose + postOpen);

  // Track ASP block state transitions after processing the line
  if (hasAspOpenTok && !hasAspCloseTok) inAsp = true;
  else if (!hasAspOpenTok && hasAspCloseTok) inAsp = false;
  // if both tokens are on the same line, keep current inAsp
  }

  const joined = out.join('\n');
  return eol === '\n' ? joined : joined.replace(/\n/g, eol);
}
