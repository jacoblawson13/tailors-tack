import { useId, useState } from "react";

import { errorMessage, type Material } from "../api/client";
import { useUpdateFiledMaterials } from "../api/queries";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { Alert } from "./Alert";
import { Button } from "./Button";

type Editable = { key: number; name: string; quantity: string; unit: string };
let nextKey = 0;
function editable(materials: Material[]): Editable[] {
  return materials.map((material) => ({
    key: ++nextKey,
    name: material.name,
    quantity: material.quantity ?? "",
    unit: material.unit ?? "",
  }));
}

/** One shared editor used in both the reader and a project's own folder. */
export function PatternMaterialsEditor({
  patternId,
  projectId,
  projectName,
  materialNotes,
  materials,
  className = "mt-3 rounded-xl border border-line bg-white p-3 text-sm",
}: {
  patternId: number;
  projectId: number;
  projectName: string;
  materialNotes: string;
  materials: Material[];
  /** The box around it; the file page shows it as a plain row instead. */
  className?: string;
}) {
  const notesId = useId();
  const [notes, setNotes] = useState(materialNotes);
  const [rows, setRows] = useState<Editable[]>(() => editable(materials));
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const update = useUpdateFiledMaterials();
  const online = useOnlineStatus();

  function changeRow(index: number, key: "name" | "quantity" | "unit", value: string) {
    setRows((current) =>
      current.map((item, i) => (i === index ? { ...item, [key]: value } : item)),
    );
    setSaved(false);
  }

  return (
    <section aria-label={`Materials for ${projectName}`} className={className}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold">Materials</h4>
        {online && !editing && (
          <Button
            variant="secondary"
            className="!min-h-9 !px-2"
            onClick={() => {
              setEditing(true);
            }}
          >
            Edit materials
          </Button>
        )}
      </div>
      {editing ? (
        <form
          className="mt-3 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (rows.some((row) => !row.name.trim())) {
              setError("Enter a name for every material, or remove its empty row.");
              return;
            }
            setError("");
            update.mutate(
              {
                projectId,
                patternId,
                materialNotes: notes,
                materials: rows.map((row) => ({
                  name: row.name.trim(),
                  quantity: row.quantity.trim() || null,
                  unit: row.unit.trim() || null,
                })),
              },
              {
                onSuccess: () => {
                  setEditing(false);
                  setSaved(true);
                },
              },
            );
          }}
        >
          <ul className="space-y-3">
            {rows.map((row, index) => (
              <li key={row.key} className="rounded-lg border border-line p-2">
                <label className="block font-medium">
                  Material name
                  <input
                    required
                    value={row.name}
                    onChange={(e) => {
                      changeRow(index, "name", e.target.value);
                    }}
                    className="mt-1 w-full rounded-control border border-field p-2"
                  />
                </label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label>
                    Quantity (optional)
                    <input
                      value={row.quantity}
                      onChange={(e) => {
                        changeRow(index, "quantity", e.target.value);
                      }}
                      className="mt-1 w-full rounded-control border border-field p-2"
                    />
                  </label>
                  <label>
                    Unit (optional)
                    <input
                      value={row.unit}
                      onChange={(e) => {
                        changeRow(index, "unit", e.target.value);
                      }}
                      className="mt-1 w-full rounded-control border border-field p-2"
                    />
                  </label>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={index === 0}
                    onClick={() => {
                      setRows((all) => {
                        const reordered = [...all];
                        const previous = reordered[index - 1];
                        const current = reordered[index];
                        if (previous === undefined || current === undefined) return all;
                        reordered[index - 1] = current;
                        reordered[index] = previous;
                        return reordered;
                      });
                    }}
                  >
                    Move up
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={index === rows.length - 1}
                    onClick={() => {
                      setRows((all) => {
                        const reordered = [...all];
                        const current = reordered[index];
                        const next = reordered[index + 1];
                        if (current === undefined || next === undefined) return all;
                        reordered[index] = next;
                        reordered[index + 1] = current;
                        return reordered;
                      });
                    }}
                  >
                    Move down
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setRows((all) => all.filter((item) => item.key !== row.key));
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setRows((all) => [...all, { key: ++nextKey, name: "", quantity: "", unit: "" }]);
            }}
          >
            Add material
          </Button>
          <label htmlFor={notesId} className="block font-medium">
            Material notes
            <textarea
              id={notesId}
              rows={3}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setSaved(false);
              }}
              className="mt-1 w-full rounded-control border border-field p-2"
            />
          </label>
          {error && <Alert>{error}</Alert>}
          {update.isError && (
            <Alert>Materials could not be saved. {errorMessage(update.error)}</Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? "Saving…" : "Save materials"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={update.isPending}
              onClick={() => {
                setEditing(false);
                setRows(editable(materials));
                setNotes(materialNotes);
                setError("");
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          {materials.length ? (
            <ul className="mt-2 list-inside list-disc space-y-1">
              {materials.map((material) => (
                <li key={material.id}>
                  {material.name}
                  {material.quantity && ` — ${material.quantity}`}
                  {material.unit && ` ${material.unit}`}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-muted">No materials recorded.</p>
          )}
          {materialNotes && <p className="mt-2 whitespace-pre-wrap">{materialNotes}</p>}
          {saved && (
            <p role="status" className="mt-2 text-muted">
              Materials saved.
            </p>
          )}
          {!online && <p className="mt-2 text-muted">Materials are read-only while offline.</p>}
        </>
      )}
    </section>
  );
}
