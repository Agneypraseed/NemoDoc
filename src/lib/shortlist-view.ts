import type { ShortlistField, VerifiedShortlist } from "../shortlist-types";
import { comparisonColumn } from "../shortlist-types";

export function fieldLabel(field: ShortlistField) {
  const name = field.key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ");
  return field.benchmark
    ? [
        name,
        field.benchmark.name,
        field.benchmark.language,
        field.benchmark.split,
        field.benchmark.metric,
      ].join(" · ")
    : name;
}

export function shortlistColumns(shortlist: VerifiedShortlist) {
  const columns = new Map<string, ShortlistField>();
  for (const candidate of shortlist.candidates)
    for (const field of candidate.fields)
      columns.set(comparisonColumn(field), field);
  return columns;
}
