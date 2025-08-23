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
  let vbDepth = 0; // indentation depth within multi-line ASP block
  const out: string[] = [];

  // HTML helpers
  const voidTags = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
  const htmlOpenTag = /^<([a-zA-Z0-9\-]+)(?=[\s>])/; // at start of trimmed line
  const htmlCloseTag = /^<\//; // at start of trimmed line
  const htmlSelfClosingEnd = /\/>\s*$/;

  // VB helpers
  const vbEndFirst = /^(?:End\s+(?:If|Sub|Function|Select|With|Class|Property)|Loop|Wend|Next)\b/i;
  const vbOpenAfter = /^(?:If\b.*\bThen\b(?!.*\bEnd If\b)|For\b|Do\b|While\b|Select\s+Case\b|Sub\b|Function\b|With\b|Class\b|Property\b)\b/i;

    // Helper to classify a VB code line (without ASP delimiters)
    function classifyVB(vbLine: string) {
      const trimmed = vbLine.trim();
      let singleLineIf = false;
      if (/^If\b/i.test(trimmed)) {
        const thenIdx = trimmed.toLowerCase().lastIndexOf('then');
        if (thenIdx !== -1) {
          const afterThen = trimmed.slice(thenIdx + 4).trim();
          if (afterThen.length > 0 && afterThen[0] !== "'") singleLineIf = true;
        }
      }
      const isEnd = vbEndFirst.test(trimmed);
      const isElseLike = /^(?:Else(?:If\b.*\bThen)?|Case\b.*)/i.test(trimmed); // Else, ElseIf, Case
      const isPureMultiIf = /^If\b.*\bThen$/i.test(trimmed); // ends with Then only
      const isOpener = (!singleLineIf && (isPureMultiIf || (vbOpenAfter.test(trimmed) && !isEnd && !isElseLike)));
      return { isEnd, isElseLike, isOpener, singleLineIf };
    }

  for (let i = 0; i < lines.length; i++) {
    let raw = lines[i];

    // Simple trimming for EOL whitespace
    if (cfg.trimTrailingWhitespace) raw = raw.replace(/[\t ]+$/g, '');

  // Detect ASP delimiters and determine the VB code portion for analysis
  const hasAspOpenTok = /<%[\-=!]?/.test(raw);
  const hasAspCloseTok = /%>/.test(raw);
  const hasAsp = hasAspOpenTok || hasAspCloseTok || inAsp;
  // codePart no longer needed (vbDepth logic handles indentation)

    // Compute pre-close (outdent before print) and post-open (indent after print)
    let preClose = 0;
    let postOpen = 0;

  const trimmedStart = raw.trimStart();

    // HTML deltas only when NOT inside ASP and the line itself isn't ASP code
    let isHtmlOpenLine = false;
    if (!inAsp && !hasAsp) {
      if (htmlCloseTag.test(trimmedStart)) {
        preClose += 1;
      }
      const mOpen = trimmedStart.match(htmlOpenTag);
      if (mOpen) {
        const tag = mOpen[1].toLowerCase();
        const isVoid = voidTags.has(tag);
        const isSelf = htmlSelfClosingEnd.test(trimmedStart);
        const isDecl = /^<!|^<\?/.test(trimmedStart); // comments/doctype/pi
        const isClosing = htmlCloseTag.test(trimmedStart);
        isHtmlOpenLine = !isVoid && !isSelf && !isDecl && !isClosing;
        if (isHtmlOpenLine) {
          postOpen += 1;
          if (/<\/\s*[a-zA-Z]/.test(trimmedStart)) {
            postOpen -= 1; // neutralize open if close also present
          }
        }
      }
    }

  // Remove VB influence from global HTML indent; handle with vbDepth locally.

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
    const openIdx = lineText.indexOf('<%');
    const closeIdx = lineText.indexOf('%>');

    // SINGLE-LINE ASP BLOCK (<% code %>)
    const trimmedLine = lineText.trim();
    const pureSingleAsp = /^<%[=!-]?.*%>$/.test(trimmedLine);
    if (pureSingleAsp && openIdx !== -1 && closeIdx !== -1 && openIdx < closeIdx) {
      const tokenMatch = trimmedLine.match(/^<%[=!-]?/);
      if (tokenMatch) {
        const token = tokenMatch[0];
        const innerRaw = trimmedLine.slice(token.length, trimmedLine.length - 2); // drop %>
        const codeInner = normalizeVbSpacing(innerRaw.trim());
        if (token === '<%=' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(codeInner)) {
          out.push(makeIndent(baseIndent, cfg) + token + codeInner + '%>');
        } else if (token === '<%=') {
          const formatted = codeInner.length ? `${token} ${codeInner} %>` : token + '%>';
          out.push(makeIndent(baseIndent, cfg) + formatted);
        } else {
          const formatted = codeInner.length ? `${token} ${codeInner} %>` : token + '%>';
          out.push(makeIndent(baseIndent, cfg) + formatted);
        }
        continue;
      }
    } else if (!inAsp && hasAspOpenTok && hasAspCloseTok && !pureSingleAsp) {
      // Inline ASP expression(s) embedded in HTML/text (both delimiters on same line, not already inside a multi-line block);
      // rewrite each expression but keep surrounding HTML/text intact.
      const replaced = lineText.replace(/<%[=!-]?([\s\S]*?)%>/g, (m, g1) => {
        const token = m.match(/^<%[=!-]?/)! [0];
        const inner = normalizeVbSpacing(g1.trim());
        if (token === '<%=' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(inner)) {
          return token + inner + '%>';
        }
        if (token === '<%=') {
          return inner.length ? `${token} ${inner} %>` : token + '%>';
        }
        return inner.length ? `${token} ${inner} %>` : token + '%>';
      });
      out.push(makeIndent(baseIndent, cfg) + replaced);
      continue;
    }

    // MULTI-LINE OPEN: line has opening <% without %> (or we are already inside)
    let skipStateReset = false;
    if (hasAspOpenTok && !hasAspCloseTok) {
      // Separate any code after opening token to its own logical line
      const tokenMatch = lineText.match(/<%[=!-]?/);
      if (tokenMatch) {
        const token = tokenMatch[0];
        const after = lineText.slice(lineText.indexOf(token) + token.length).trim();
        // Opening delimiter line
        out.push(makeIndent(baseIndent, cfg) + token);
        if (!inAsp) {
          inAsp = true;
          vbDepth = 0; // only reset when truly entering a new block
        }
        if (after.length > 0) {
          const { isElseLike, isOpener } = classifyVB(after);
          // Pre (Else/End would outdent, but improbable immediately after <%)
          out.push(makeIndent(baseIndent + vbDepth, cfg) + normalizeVbSpacing(after));
          // Post adjustments
          if (isElseLike) {
            vbDepth = vbDepth + 1; // body after Else/Case
          } else if (isOpener) {
            vbDepth = vbDepth + 1;
          }
        }
        skipStateReset = true; // prevent bottom-of-loop reset wiping vbDepth
        continue;
      }
    }

    // MULTI-LINE CLOSE: line has %> and we are in ASP block, ensure delimiter on its own line
    if (inAsp && hasAspCloseTok && !hasAspOpenTok) {
      const before = lineText.replace(/%>.*$/, '').trim();
      if (before.length > 0) {
        const { isEnd, isElseLike, isOpener } = classifyVB(before);
        // Pre adjustments
        if (isEnd || isElseLike) {
          vbDepth = Math.max(0, vbDepth - 1);
        }
        out.push(makeIndent(baseIndent + vbDepth, cfg) + normalizeVbSpacing(before));
        // Post
        if (isElseLike) {
          vbDepth++;
        } else if (isOpener) {
          vbDepth++;
        }
      }
      out.push(makeIndent(baseIndent, cfg) + '%>');
      inAsp = false;
      vbDepth = 0;
      continue;
    }

    // Inside ASP (regular code line)
    if (inAsp) {
      const trimmed = lineText.trim();
      const isDelimiterOnly = /^(?:<%[\-=!]?|%>)$/.test(trimmed);
      if (isDelimiterOnly) {
        out.push(makeIndent(baseIndent, cfg) + trimmed);
        continue;
      }
      const { isEnd, isElseLike, isOpener } = classifyVB(trimmed);
      // Pre (outdent before printing End/Else/Case)
      if (isEnd || isElseLike) {
        vbDepth = Math.max(0, vbDepth - 1);
      }
      out.push(makeIndent(baseIndent + vbDepth, cfg) + normalizeVbSpacing(lineText));
      // Post (increase for openers & Else/Case for their body)
      if (isElseLike) {
        vbDepth++;
      } else if (isOpener) {
        vbDepth++;
      }
      continue;
    }

    // Outside ASP, just output
    out.push(makeIndent(baseIndent, cfg) + lineText);

  // Update indent for next line
  indent = Math.max(0, indent - preClose + postOpen);

  // Track ASP block state transitions after processing the line
  if (!skipStateReset) {
    if (hasAspOpenTok && !hasAspCloseTok) {
      // Enter ASP block when delimiter appears alone on this line (only if not already inside)
      if (!inAsp) {
        inAsp = true;
        vbDepth = 0;
      }
    } else if (!hasAspOpenTok && hasAspCloseTok) {
      inAsp = false;
      vbDepth = 0;
    }
  }
  // if both tokens are on the same line, keep current inAsp
  }

  const joined = out.join('\n');
  return eol === '\n' ? joined : joined.replace(/\n/g, eol);
}
