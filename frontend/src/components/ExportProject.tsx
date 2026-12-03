import { useEffect, useRef, useState } from "react";

import { ApiError, errorMessage } from "../api/client";
import { exportProject } from "../api/projectExport";
import { Button } from "./Button";

export function ExportProject({ projectId }: { projectId: number }) {
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const [download, setDownload] = useState<{ url: string; filename: string } | null>(null);
  const request = useRef<AbortController | null>(null);
  const downloadUrl = useRef<string | null>(null);

  useEffect(
    () => () => {
      request.current?.abort();
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
    },
    [],
  );

  async function prepare() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPreparing(true);
    setError("");
    setDownload(null);
    if (downloadUrl.current) {
      URL.revokeObjectURL(downloadUrl.current);
      downloadUrl.current = null;
    }

    try {
      const { file, filename } = await exportProject(projectId, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(file);
      downloadUrl.current = url;
      setDownload({ url, filename });

      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(
          failure instanceof ApiError
            ? errorMessage(failure)
            : "Couldn’t prepare the ZIP. Please try again.",
        );
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPreparing(false);
    }
  }

  return (
    <div>
      <Button type="button" variant="secondary" disabled={preparing} onClick={() => void prepare()}>
        {preparing ? "Preparing ZIP…" : "Export Project"}
      </Button>
      <span role="status" className="sr-only">
        {preparing ? "Preparing project export." : download ? "Project ZIP is ready." : ""}
      </span>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      {download && (
        <a
          className="ml-2 inline-flex min-h-11 items-center px-2 text-sm font-semibold underline"
          href={download.url}
          download={download.filename}
        >
          Save ZIP
        </a>
      )}
    </div>
  );
}
