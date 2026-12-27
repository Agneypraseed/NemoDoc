import assert from "node:assert/strict";
import test from "node:test";
import { pdfContents, pdfSections } from "../src/lib/pdf-sections.ts";

test("the PDF outline wins, combines shared pages and keeps the preface in range", () => {
  const pages = ["Cover", "Preface", "Text", "Chapter 2", "Text", "Text"];
  const outline = [
    { page: 5, title: " Methods ", depth: 1 },
    { page: 3, title: "Part I", depth: 0 },
    { page: 3, title: "Background", depth: 1 },
    { page: 4, title: " ", depth: 1 },
    { page: 0, title: "Outside", depth: 0 },
    { page: 4.5, title: "Invalid", depth: 0 },
    { page: 7, title: "Missing", depth: 0 },
  ];
  assert.deepEqual(pdfSections(pages, outline), [
    { start: 1, end: 2, title: "Pages 1–2" },
    { start: 3, end: 4, title: "Background" },
    { start: 5, end: 6, title: "Methods" },
  ]);
});

test("missing bookmarks fall back to chapter and numbered section titles", () => {
  const pages = [
    "Chapter   1: The Coast\nAn introduction.",
    "Coastal marshes",
    "1.1 Sea Level\nThe role of tides.",
    "Chapter 2, we will consider this in detail.",
    "Chapter 2\nMangroves",
    "Section 2.1 — Roots",
  ];
  assert.deepEqual(pdfSections(pages, []), [
    { start: 1, end: 2, title: "Chapter 1: The Coast" },
    { start: 3, end: 4, title: "1.1 Sea Level" },
    { start: 5, end: 5, title: "Chapter 2" },
    { start: 6, end: 6, title: "Section 2.1 — Roots" },
  ]);
});

test("repeated textbook headers with printed page numbers leave section boundaries stable", () => {
  const pages = [
    "Overview\n10.2 Maximum Variance Perspective",
    "10.2 Maximum Variance Perspective   321\n10.2.1 Directions",
    "322   Dimensionality Reduction\n1   S   =   2",
    "10.2 Maximum Variance Perspective   323",
    "10.3 Projection Perspective   325\n10.3 Projection Perspective",
    "326   Dimensionality Reduction",
    "10.3 Projection Perspective   327",
  ];
  assert.deepEqual(pdfSections(pages, []), [
    { start: 1, end: 4, title: "10.2 Maximum Variance Perspective" },
    { start: 5, end: 7, title: "10.3 Projection Perspective" },
  ]);
});

test("contents, equations and prose do not create sections", () => {
  const pages = [
    "Table of contents\nChapter 1\nChapter 2",
    "1.1 Introduction ........ 10",
    "3.14\n(10.44)\n10.1 X = 2",
    "Section 10.1 describes the algorithm.",
    "The method\n1. Calculate the covariance",
    "Continued",
    "",
  ];
  assert.deepEqual(pdfSections(pages, [{ page: 1, title: "Book", depth: 0 }]), [
    { start: 1, end: 3, title: "Pages 1–3" },
    { start: 4, end: 6, title: "Pages 4–6" },
    { start: 7, end: 7, title: "Page 7" },
  ]);
});

test("short PDFs without boundaries have one section per page only if distinct", () => {
  assert.deepEqual(pdfSections([], []), []);
  assert.deepEqual(pdfSections(["Chapter 1"], []), []);
  assert.deepEqual(pdfSections(["", "", ""], []), [
    { start: 1, end: 1, title: "Page 1" },
    { start: 2, end: 2, title: "Page 2" },
    { start: 3, end: 3, title: "Page 3" },
  ]);
});

test("native chapter bookmarks keep depth and shared page starts through the last descendant", () => {
  const tree = pdfContents(Array(8).fill(""), [
    { page: 2, title: "A", depth: 0 },
    { page: 2, title: "A.1", depth: 1 },
    { page: 3, title: "A.1.a", depth: 2 },
    { page: 4, title: "A.2", depth: 1 },
    { page: 6, title: "B", depth: 0 },
    { page: 6, title: "B.1", depth: 1 },
    { page: 6, title: "B.2", depth: 1 },
    { page: 10, title: "Out of range", depth: 0 },
  ]);
  assert.deepEqual(tree, [
    { start: 1, end: 1, title: "Page 1", children: [] },
    {
      start: 2,
      end: 5,
      title: "A",
      children: [
        {
          start: 2,
          end: 3,
          title: "A.1",
          children: [{ start: 3, end: 3, title: "A.1.a", children: [] }],
        },
        { start: 4, end: 5, title: "A.2", children: [] },
      ],
    },
    {
      start: 6,
      end: 8,
      title: "B",
      children: [
        { start: 6, end: 6, title: "B.1", children: [] },
        { start: 6, end: 8, title: "B.2", children: [] },
      ],
    },
  ]);
});

test("the PCA chapter has a multiline title and one child per section without duplicate running heads", () => {
  const pages = Array<string>(31).fill("");
  pages[0] =
    "10 \nDimensionality Reduction with Principal\nComponent Analysis \nWorking directly with high-dimensional data";
  const starts = [2, 4, 9, 17, 19, 20, 23, 27];
  const titles = [
    "Problem Setting",
    "Maximum Variance Perspective",
    "Projection Perspective",
    "Eigenvector Computation",
    "PCA in High Dimensions",
    "Key Steps",
    "Latent Variable Perspective",
    "Further Reading",
  ];
  starts.forEach((start, i) => {
    pages[start - 1] = `10.${i + 1} ${titles[i]}`;
  });
  pages[6] = "10.2 Maximum Variance Perspective   323";
  const tree = pdfContents(pages, []);
  assert.equal(tree.length, 1);
  assert.equal(
    tree[0].title,
    "10. Dimensionality Reduction with Principal Component Analysis",
  );
  assert.equal(tree[0].start, 1);
  assert.equal(tree[0].end, 31);
  assert.deepEqual(
    tree[0].children.map((child) => child.start),
    starts,
  );
  assert.deepEqual(
    tree[0].children.map((child) => child.end),
    [3, 8, 16, 18, 19, 22, 26, 31],
  );
  assert.equal(pdfSections(pages, [])[0].end, 1);
});

test("inferred chapters group numbered sections and leave single unrelated sections independent", () => {
  const tree = pdfContents(
    [
      "Chapter 1: Sea",
      "1.1 Tides",
      "Section 1.2 — Waves",
      "Chapter 2: Land",
      "2.1 Mountains",
      "2.2 Plains",
      "4.1 Temperatures",
      "5.1 Climates",
      "5.2 Storms",
    ],
    [],
  );
  assert.deepEqual(
    tree.map(({ title, start, end, children }) => [
      title,
      start,
      end,
      children.map((c) => c.start),
    ]),
    [
      ["Chapter 1: Sea", 1, 3, [2, 3]],
      ["Chapter 2: Land", 4, 6, [5, 6]],
      ["4.1 Temperatures", 7, 7, []],
      ["Chapter 5", 8, 9, [8, 9]],
    ],
  );
});

test("unstructured pages and single-page PDFs have plain contents nodes", () => {
  assert.deepEqual(pdfContents([], []), []);
  assert.deepEqual(pdfContents(["Chapter 1"], []), [
    { start: 1, end: 1, title: "Page 1", children: [] },
  ]);
  assert.deepEqual(pdfContents(["", "", "", ""], []), [
    { start: 1, end: 3, title: "Pages 1–3", children: [] },
    { start: 4, end: 4, title: "Page 4", children: [] },
  ]);
});
