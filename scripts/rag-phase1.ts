import { readFile } from "node:fs/promises";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { chunks } from "../server/semantic.ts";

const fonts = path.resolve("node_modules/pdfjs-dist/standard_fonts");
const task = getDocument({
    data: new Uint8Array(await readFile("output/travel-policy.pdf")),
    standardFontDataUrl: fonts.replaceAll("\\", "/") + "/",
});

try {
    const pdf = await task.promise;
    const pages: string[] = [];

    for (let page = 1; page <= pdf.numPages; page++) {
        const { items } = await (await pdf.getPage(page)).getTextContent();
        pages.push(
            items
                .map((item) => ("str" in item ? item.str : ""))
                .join(" ")
                .trim(),
        );
    }

    const passages = chunks([{ id: "travel-policy", name: "Travel Policy", pages }]);
    console.table(passages.map(({ page, text }) => ({ page, text })));
} finally {
    await task.destroy();
}
