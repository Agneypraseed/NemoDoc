/** Inclusive, one-based page numbers, like the reader and PDF outline. */
export interface PdfSection {
  start: number;
  end: number;
  title: string;
}

export type PdfContentsNode = PdfSection & { children: PdfContentsNode[] };

export const sectionKey = ({ start, end }: Pick<PdfSection, "start" | "end">) =>
  `${start}-${end}`;

interface OutlineEntry {
  title: string;
  page: number;
  depth: number;
}

function validBookmark({ page, title }: OutlineEntry, count: number) {
  return Number.isInteger(page) && page >= 1 && page <= count && !!title.trim();
}

function pageLabel(start: number, end: number) {
  return start === end ? `Page ${start}` : `Pages ${start}–${end}`;
}

function pageHeading(text: string) {
  const lines = text.split(/\r?\n/);
  if (
    lines
      .slice(0, 4)
      .some((line) => /^(?:table of )?contents$/i.test(line.trim()))
  )
    return;

  for (const [index, raw] of lines.entries()) {
    if (raw.length > 120 || /\.{2,}|…|[=∑∫]/.test(raw)) continue;
    // Textbooks often put the printed page number after the running head.
    const line = raw
      .trim()
      .replace(/^(\d+\.\d+\s+.+?)\s{2,}\d+\b.*$/, "$1")
      .replace(/\s+/g, " ");
    const match =
      /^((?:chapter|section) )?(\d{1,3}(?:\.\d{1,3})?)(?:[.:]? (?:[-–—] )?(.+))?$/i.exec(
        line,
      );
    if (!match) continue;
    const [, label, number, title] = match;
    // A standalone number is more likely a page number; a numbered item
    // inside a paragraph is more likely a list than a section boundary.
    if (
      !label &&
      !number.includes(".") &&
      !(index === 0 && line.startsWith(number + ". "))
    )
      continue;
    if (!title && !label) continue;
    if (
      title &&
      (!/^[\p{Lu}\p{Lt}\p{Lo}]/u.test(title) || /[.,;\-]$/.test(title))
    )
      continue;
    return line;
  }
}

export function pdfSections(
  pages: string[],
  outline: OutlineEntry[],
): PdfSection[] {
  if (pages.length < 2) return [];
  const starts = new Map<number, string>();
  for (const entry of outline)
    if (validBookmark(entry, pages.length))
      starts.set(entry.page, entry.title.trim());
  if (!starts.size || (starts.size === 1 && starts.has(1))) {
    const seen = new Set<string>();
    pages.forEach((text, index) => {
      const title = pageHeading(text);
      if (!title || seen.has(title)) return;
      seen.add(title);
      if (!starts.has(index + 1)) starts.set(index + 1, title);
    });
  }
  if (!starts.has(1)) starts.set(1, "");
  if (starts.size === 1) {
    const step = pages.length <= 3 ? 1 : 3;
    starts.set(1, "");
    for (let page = 1 + step; page <= pages.length; page += step)
      starts.set(page, "");
  }
  return [...starts.keys()]
    .sort((a, b) => a - b)
    .map((start, index, numbers) => {
      const end = (numbers[index + 1] ?? pages.length + 1) - 1;
      return { start, end, title: starts.get(start) || pageLabel(start, end) };
    });
}

function chapterOfSection(title: string) {
  return /^(?:section )?(\d+)\.\d+\b/i.exec(title)?.[1];
}

// A number on a line by itself might be a printed page number. Only treat
// it as a chapter opener if followed by a matching numbered section.
function chapterOpener(text: string, number: string) {
  const [first, ...lines] = text.trim().split(/\r?\n/, 3);
  if (first.trim() !== number) return;
  const title: string[] = [];
  for (const line of lines) {
    const part = line.trim().replace(/\s+/g, " ");
    if (!/^[\p{Lu}\p{Lo}][\p{L} &’'\-]{1,72}$/u.test(part)) break;
    title.push(part);
  }
  if (title.length) return `${number}. ${title.join(" ")}`;
}

function inferredOutline(pages: string[], sections: PdfSection[]) {
  const result: OutlineEntry[] = [];
  let chapter: string | undefined;
  for (const [index, section] of sections.entries()) {
    const { start, end, title } = section;
    if (title === pageLabel(start, end)) continue;
    const number = chapterOfSection(title);
    if (!number) {
      chapter = /^(?:chapter )?(\d+)\b/i.exec(title)?.[1];
      result.push({ title, page: start, depth: 0 });
      continue;
    }

    if (chapter !== number) {
      chapter = undefined;
      const previous = sections[index - 1];
      const first = previous ? previous.start : 1;
      for (let page = start; page >= first; page--) {
        const heading = chapterOpener(pages[page - 1], number);
        if (heading) {
          result.push({ title: heading, page, depth: 0 });
          chapter = number;
          break;
        }
      }
      if (
        !chapter &&
        chapterOfSection(sections[index + 1]?.title ?? "") === number
      ) {
        result.push({ title: `Chapter ${number}`, page: start, depth: 0 });
        chapter = number;
      }
    }
    result.push({ title, page: start, depth: chapter ? 1 : 0 });
  }
  return result;
}

/** Preserve nested bookmarks for navigation without changing the flat search ranges. */
export function pdfContents(
  pages: string[],
  outline: OutlineEntry[],
): PdfContentsNode[] {
  if (!pages.length) return [];
  if (pages.length === 1)
    return [{ start: 1, end: 1, title: pageLabel(1, 1), children: [] }];
  let entries = outline
    .filter((entry) => validBookmark(entry, pages.length))
    .sort((a, b) => a.page - b.page);
  if (!entries.length || (entries.length === 1 && entries[0].page === 1)) {
    const sections = pdfSections(pages, []);
    entries = inferredOutline(pages, sections);
    if (!entries.length) return sections.map((s) => ({ ...s, children: [] }));
  }

  const roots: PdfContentsNode[] = [];
  if (entries[0].page > 1) {
    const end = entries[0].page - 1;
    roots.push({ start: 1, end, title: pageLabel(1, end), children: [] });
  }
  // Close a bookmark only at its next sibling or an ancestor's sibling.
  // A chapter and its first child may legitimately start on the same page.
  const stack: { node: PdfContentsNode; depth: number }[] = [];
  for (const { title, page, depth } of entries) {
    while (stack.length && stack[stack.length - 1].depth >= depth) {
      const { node } = stack.pop()!;
      node.end = Math.max(node.start, page - 1);
    }
    const node = {
      start: page,
      end: pages.length,
      title: title.trim(),
      children: [],
    };
    const siblings = stack.at(-1)?.node.children ?? roots;
    siblings.push(node);
    stack.push({ node, depth });
  }
  return roots;
}
