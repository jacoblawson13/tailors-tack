import { lazy, Suspense } from "react";
import { useNavigate } from "react-router";

import { useUploadPattern } from "../../api/queries";
import type { AddedState } from "../../pages/LibraryPage";

const ScannerDialog = lazy(() => import("./ScannerDialog"));

export function PatternScanner({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const upload = useUploadPattern();

  async function save(file: File, title: string) {
    const pattern = await upload.mutateAsync({
      title,
      files: [file],
      designer: "",
      designerTags: [],
      kind: "pattern",
      kindName: "",
    });
    const state: AddedState = { added: pattern.title };
    onClose();
    void navigate("/patterns", { state });
  }

  return (
    <Suspense fallback={<p role="status">Opening scanner…</p>}>
      <ScannerDialog initialTitle="" onClose={onClose} onFinish={save} />
    </Suspense>
  );
}
