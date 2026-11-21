import {
  MAX_JSON_REQUEST_BYTES,
  MAX_PAGE_TEXT_LENGTH,
  MAX_REQUEST_SOURCES,
  MAX_SOURCE_ID_LENGTH,
  MAX_SOURCE_NAME_LENGTH,
  MAX_SOURCE_PAGES,
} from "../request-limits";
import type { Source } from "../types";

type RequestSource = Pick<Source, "id" | "name" | "pages">;
export type SourceRequest = {
  sources: RequestSource[];
  [field: string]: unknown;
};

const requestTooLarge =
  "This request exceeds 12 MB. Select fewer sources or reduce the request size.";

export function jsonRequestBody(body: unknown) {
  const json = JSON.stringify(body);
  if (
    json !== undefined &&
    json.length > MAX_JSON_REQUEST_BYTES / 3 &&
    new Blob([json]).size > MAX_JSON_REQUEST_BYTES
  )
    throw new Error(requestTooLarge);
  return json;
}

export function sourceRequestBody(body: SourceRequest) {
  if (!body.sources.length) throw new Error("Select at least one source.");
  if (body.sources.length > MAX_REQUEST_SOURCES)
    throw new Error(
      `Select up to ${MAX_REQUEST_SOURCES} sources per request. You selected ${body.sources.length}.`,
    );
  let pageTextLength = 0;
  for (const source of body.sources) {
    if (source.name.length > MAX_SOURCE_NAME_LENGTH)
      throw new Error(
        `Deselect sources with names over ${MAX_SOURCE_NAME_LENGTH} characters.`,
      );
    if (source.id.length > MAX_SOURCE_ID_LENGTH)
      throw new Error(`Deselect "${source.name}". Its source ID is too long.`);
    if (source.pages.length > MAX_SOURCE_PAGES)
      throw new Error(
        `Deselect "${source.name}". This request supports up to ${MAX_SOURCE_PAGES} pages per source.`,
      );
    for (const [index, text] of source.pages.entries()) {
      if (text.length > MAX_PAGE_TEXT_LENGTH)
        throw new Error(
          `Deselect "${source.name}". Page or slide ${index + 1} exceeds the text limit for one request.`,
        );
      pageTextLength += text.length;
      if (pageTextLength > MAX_JSON_REQUEST_BYTES)
        throw new Error(requestTooLarge);
    }
  }
  return jsonRequestBody(body);
}
