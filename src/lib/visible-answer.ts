/** Literal Markdown code ranges, including variable-length fenced blocks and
 * backtick spans. Offsets refer to the original text. */
export function markdownCodeRanges(text: string) {
  const ranges: { start: number; end: number }[] = [];
  const tokens =
    /^(?: {0,3}>[ \t]?)* {0,3}(`{3,}|~{3,})([^\r\n]*)|^(?: {4}|\t)[^\r\n]*|`+/gm;
  let fence = "",
    opening = 0;
  for (let match; (match = tokens.exec(text));) {
    const [, mark, info] = match;
    if (fence) {
      if (mark?.startsWith(fence) && !info.trim()) {
        ranges.push({ start: opening, end: tokens.lastIndex });
        fence = "";
      }
      continue;
    }
    if (mark && (mark[0] === "~" || !info.includes("`"))) {
      fence = mark;
      opening = match.index;
      continue;
    }
    const ticks = mark ?? match[0];
    if (!ticks.startsWith("`")) {
      ranges.push({ start: match.index, end: tokens.lastIndex });
      continue;
    }
    const start = mark ? match.index + match[0].indexOf(mark) : match.index;
    tokens.lastIndex = start + ticks.length;
    const close = new RegExp("(?<!`)`{" + ticks.length + "}(?!`)", "g");
    close.lastIndex = tokens.lastIndex;
    const end = close.exec(text);
    if (
      end &&
      !/\r?\n[ \t]*\r?\n/.test(text.slice(tokens.lastIndex, end.index))
    ) {
      ranges.push({ start, end: close.lastIndex });
      tokens.lastIndex = close.lastIndex;
    }
  }
  if (fence) ranges.push({ start: opening, end: text.length });
  return ranges;
}

export function mapMarkdownProse(
  text: string,
  transform: (prose: string) => string,
  code: (literal: string) => string = (literal) => literal,
) {
  let start = 0,
    result = "";
  for (const range of markdownCodeRanges(text)) {
    result +=
      transform(text.slice(start, range.start)) +
      code(text.slice(range.start, range.end));
    start = range.end;
  }
  return result + transform(text.slice(start));
}

/** Some providers precede their final answer with a planning block whose
 * opening tag was omitted. Only a standalone, unmatched closing tag acts as
 * this boundary. Interpret tags outside literal code in model responses only. */
export function visibleAnswer(text: string) {
  const tags = /<(\/?)(think|analysis|reasoning)\b[^<>\r\n]*>/gi;
  if (!tags.test(text)) return text;
  tags.lastIndex = 0;
  const code = markdownCodeRanges(text);
  const hidden: string[] = [];
  let range = 0,
    start = 0,
    output = "";
  for (let tag; (tag = tags.exec(text));) {
    while (range < code.length && code[range].end <= tag.index) range++;
    if (range < code.length && code[range].start <= tag.index) continue;
    if ((/\\+$/.exec(text.slice(0, tag.index))?.[0].length ?? 0) % 2 === 1)
      continue;
    const name = tag[2].toLowerCase();
    if (!tag[1]) {
      if (!hidden.length) output += text.slice(start, tag.index);
      hidden.push(name);
    } else if (hidden.at(-1) === name) {
      hidden.pop();
      if (!hidden.length) start = tags.lastIndex;
    } else if (!hidden.length) {
      const lineStart = text.lastIndexOf("\n", tag.index - 1) + 1;
      const end = text.indexOf("\n", tags.lastIndex);
      if (
        !text.slice(lineStart, tag.index).trim() &&
        !text.slice(tags.lastIndex, end < 0 ? text.length : end).trim()
      ) {
        output = "";
        start = tags.lastIndex;
      }
    }
  }
  return output + (hidden.length ? "" : text.slice(start));
}
