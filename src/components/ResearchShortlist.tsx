import type {
  ShortlistObservation,
  ShortlistField,
  ShortlistCandidate,
  VerifiedShortlist,
} from "../shortlist-types";
import { comparisonColumn } from "../shortlist-types";
import { fieldLabel, shortlistColumns } from "../lib/shortlist-view";

function Observation({
  obs,
  label = obs.value,
}: {
  obs: ShortlistObservation;
  label?: string;
}) {
  return (
    <details className="shortlist-evidence">
      <summary>
        {label}{" "}
        <span aria-label={`Evidence ${obs.citationId}`}>
          [{obs.citationId}]
        </span>
      </summary>
      <blockquote>{obs.excerpt}</blockquote>
      <small>
        {obs.sourceName} · {obs.evidenceLevel} ·{" "}
        {new Date(obs.retrievedAt).toLocaleString()}
      </small>
      {obs.revision && <small>Revision {obs.revision}</small>}
      {/^https?:\/\//i.test(obs.sourceUri) ? (
        <a target="_blank" rel="noreferrer" href={obs.sourceUri}>
          Open source
        </a>
      ) : (
        <small>{obs.sourceUri}</small>
      )}
    </details>
  );
}

function FieldCell({ field }: { field?: ShortlistField }) {
  if (!field?.observations.length)
    return <td className="shortlist-missing">Missing evidence</td>;
  return (
    <td>
      {field.status === "conflicting" && <strong>Conflicting sources</strong>}
      {field.observations.map((obs, i) => {
        let label = obs.value;
        if (field.key === "Languages" && label.length > 50) {
          const tags = label
            .split(",")
            .map((s) => s.trim())
            .filter((tag) => tag && tag !== "multilingual");
          label = `${tags.length} listed languages`;
        } else if (/^\d+ parameters$/.test(label)) {
          label = `${Number.parseInt(label).toLocaleString()} parameters`;
        }
        return <Observation key={i} obs={obs} label={label} />;
      })}
    </td>
  );
}

function CandidateTable({
  candidates,
  unverified = [],
}: {
  candidates: ShortlistCandidate[];
  unverified?: string[];
}) {
  const columns = [...shortlistColumns({ candidates })];
  const isBenchmark = (field: ShortlistField) =>
    !!field.benchmark || /benchmark/i.test(field.key);
  const attributes = columns.filter(([, field]) => !isBenchmark(field));
  const benchmarks = columns.filter(([, field]) => isBenchmark(field));
  return (
    <>
      <div className="shortlist-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Candidate</th>
              {attributes.map(([key, field]) => (
                <th key={key} scope="col">
                  {fieldLabel(field)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {candidates.map((candidate) => (
              <tr key={candidate.id}>
                <th scope="row">
                  <Observation obs={candidate.identity} />
                  {unverified.includes(candidate.id) && (
                    <small>Couldn’t verify this run</small>
                  )}
                </th>
                {attributes.map(([key]) => {
                  const field = candidate.fields.find(
                    (f) => comparisonColumn(f) === key,
                  );
                  return <FieldCell key={key} field={field} />;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!!benchmarks.length && (
        <details className="shortlist-benchmarks">
          <summary>Benchmark results ({benchmarks.length})</summary>
          <div className="shortlist-scroll">
            <table aria-label="Benchmark results by evaluation">
              <thead>
                <tr>
                  <th scope="col">Evaluation</th>
                  {candidates.map((c) => (
                    <th key={c.id} scope="col">
                      {c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {benchmarks.map(([key, field]) => (
                  <tr key={key}>
                    <th scope="row">{fieldLabel(field)}</th>
                    {candidates.map((c) => (
                      <FieldCell
                        key={c.id}
                        field={c.fields.find(
                          (f) => comparisonColumn(f) === key,
                        )}
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}

export function ResearchShortlist({
  shortlist,
}: {
  shortlist: VerifiedShortlist;
}) {
  const changes = shortlist.changes;
  const name = (id: string) =>
    [...shortlist.candidates, ...(changes?.previousCandidates ?? [])].find(
      (c) => c.id === id,
    )?.name ?? id;
  return (
    <section className="research-shortlist" aria-label="Verified comparison">
      <h4>Verified comparison</h4>
      {shortlist.selectionNote && <p>{shortlist.selectionNote}</p>}
      <CandidateTable
        candidates={shortlist.candidates}
        unverified={changes?.unverified}
      />
      {changes && (
        <>
          <h5>Changes since the previous check</h5>
          {changes.added.map((id) => (
            <p key={id}>New match · {name(id)}</p>
          ))}
          {changes.changed.map(({ id, fields }) => (
            <p key={id}>
              Changed · {name(id)} · {fields.join(", ")}
            </p>
          ))}
          {changes.unverified.map((id) => (
            <p key={id}>Couldn’t verify · {name(id)}</p>
          ))}
          {!changes.added.length &&
            !changes.changed.length &&
            !changes.unverified.length && <p>No material changes.</p>}
          {changes.previousCandidates.length > 0 && (
            <details>
              <summary>Previous observations</summary>
              <CandidateTable candidates={changes.previousCandidates} />
            </details>
          )}
          {!!changes.refreshedOutsideSelection?.length && (
            <details>
              <summary>Rechecked models outside the current shortlist</summary>
              <CandidateTable candidates={changes.refreshedOutsideSelection} />
            </details>
          )}
        </>
      )}
    </section>
  );
}
