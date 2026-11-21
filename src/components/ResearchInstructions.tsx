import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { download } from "../lib/storage";

export function ResearchInstructions({
  name,
  content,
}: {
  name: string;
  content: string;
}) {
  const rendered = (
    <div className="agent-markdown-preview" aria-label="Instructions preview">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ children }) => <span>{children}</span>,
          img: ({ alt }) => <span>{alt || "Image omitted"}</span>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
  const exportInstructions = () =>
    download(
      new Blob([content], { type: "text/markdown;charset=utf-8" }),
      `${name.replace(/[^a-z0-9_-]/gi, "-")}-AGENTS.md`,
    );
  return (
    <details className="agent-role-template">
      <summary>Instructions</summary>
      {rendered}
      <button
        type="button"
        className="text-button"
        onClick={exportInstructions}
      >
        Download .md
      </button>
    </details>
  );
}
