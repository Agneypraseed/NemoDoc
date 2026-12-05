# Research connections and delivery

## Model, search and sources

In **Agent → Connections**, keep **Use notebook’s Nemotron connection** or choose a separate OpenAI-compatible model with function calling. Save the exact model ID and endpoint, then choose **Test saved model** before scheduling work. Use a provider key for hosted inference or a loopback endpoint for a local model. For Ollama’s compatible endpoint, use `http://localhost:11434/v1`. [Ollama compatibility](https://github.com/ollama/ollama/blob/main/docs/api/openai-compatibility.mdx)

Open **Settings → Search** to save and test a web-search provider. Open **Settings → MCP servers** to test Hugging Face or arXiv, or add a server with a public Streamable HTTP endpoint. Anonymous connections require no account. For OAuth, authorize in the provider’s page, then return to test the connection. For custom servers, choose the permitted research tools.

In **Agent → Research**, choose the notebook snapshots, files, web search and MCP tools the task may use. Re-save a notebook’s source permissions after editing Notes if the agent should use the revised snapshot. Web and MCP queries may use the approved task context. Read the captured evidence before relying on claims.

Custom MCP servers can provide an embedded text resource or a record in `structuredContent` or a JSON text block. Use a read operation for an original record:

```json
{
  "items": [{
    "title": "Atlas dataset record",
    "uri": "urn:catalog:atlas",
    "url": "https://catalog.example.org/atlas",
    "excerpt": "The collection includes English and German documents.",
    "revision": "edition-2",
    "level": "metadata"
  }]
}
```

See the [accepted record schema](../server/mcp/custom-evidence.ts) for field and evidence-level validation.

## Read and monitor research

Open **Agent → Dashboard → Recent work → Inspect**. Select a numbered citation to open its captured passage. **Markdown**, **Download report**, and **Save to Notes** use the same report. **Open .md** previews a report from this device. Choose **View trace** to inspect actions and specialist findings.

Choose **Save a verified comparison** and set a repeat interval under **Schedule & delivery** for a watch. Leave the local server running. When permissions change, review a paused watch under **Tasks & schedules** before resuming it.

## Ask about private files

Open **Agent → Private files** on the device running NemoDoc and Ollama. Choose an installed local Nemotron model and select the files for this question. If the model list is empty, start Ollama and choose **Find local models**. Closing this view clears its session.

## Email and WhatsApp

For email, enter your mailbox provider’s SMTP settings and save in **Agent → Connections**. A Gmail app password requires two-step verification. **Test saved SMTP connection** authenticates to the mail server. For a completed result, choose **Preview email** to inspect the sender, recipient and message before sending. [Google app passwords](https://support.google.com/accounts/answer/185833)

For WhatsApp, enter the Business Platform phone-number ID, an access token, recipient, and supported Graph API version. Schedule messages outside Meta’s customer-service window with an approved template that has one body variable. Review actual content with **Preview WhatsApp**. [WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform)

Choose delivery when creating a task to authorize recurring submissions to its selected recipient. Leave delivery unchecked for in-app results. Connection changes can pause active tasks. Create a new task after changing its delivery recipient. A submitted message has a provider receipt. For **unknown** delivery, inspect the destination before sending again.

Connections and credentials are stored locally under `data/`, outside browser ZIP backups. Protect the server’s data directory and secure any backup of it.
