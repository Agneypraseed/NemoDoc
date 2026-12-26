# NemoDoc

NemoDoc is a local notebook for reading PDFs and slides, asking source-grounded questions, and making study aids. Annotate documents, save cited answers, or schedule a research task with the sources you approve.

<video controls preload="metadata" width="100%" title="Research demo">
  <source src="docs/demo/nemodoc-agent-flow.mp4" type="video/mp4" />
</video>

[Research demo](docs/demo/nemodoc-agent-flow.mp4)

## Run locally

Install Node.js using the version range in [package.json](package.json).

```sh
npm ci
npm run dev
```

Open [NemoDoc](http://127.0.0.1:5173/app). Reading and annotation work before you configure an AI provider. Set up [research and delivery connections](docs/AGENT_CONNECTIONS.md) to use the agent. For Docker, server data, PostgreSQL and backups, see the [local deployment guide](docs/EVIDENCE_AGENTS.md).

## Your files and AI

Original notebook documents are stored in the browser. Hosted AI receives the relevant text or selected page images. Agent traces can contain your request and approved source excerpts. Review a trace before sharing it. Browser ZIP backups and server-side credentials, schedules and traces need separate backups.

When a chat model is connected, importing a readable PDF generates five or six suggested questions in the background. NemoDoc uses its notebook retrieval settings to select excerpts for the chat model. If semantic search is enabled, the embedding provider also receives text passages. The questions are saved with the PDF in your browser. Open search with **Ctrl+K** or **Cmd+K** to see them, generate questions for an older PDF, or retry a failed request. Selecting a question fills a draft for you to review before sending.

Use **Agent → Private files** with an installed local Ollama model for sensitive documents. This view processes selected files on your device.

[MIT license](LICENSE)
