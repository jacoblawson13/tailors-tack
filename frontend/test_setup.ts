import "@testing-library/jest-dom/vitest";

import { Blob as NodeBlob, File as NodeFile } from "node:buffer";

import { cleanup } from "@testing-library/react";

import { resetFakePdf } from "./src/test/fakePdf";
import { resetUploadDraftsForTests } from "./src/lib/sessionUploadDraft";
import { resetFake } from "./src/test/handlers";
import { installIntersectionObserver, resetScroll } from "./src/test/intersectionObserver";
import { installPointerCapture } from "./src/test/pointer";
import { installScrollIntoView, scrollIntoView } from "./src/test/scroll";
import { server } from "./src/test/server";

// jsdom supplies its own FormData, File, and Blob, but fetch and Request come from
// Node, and Node cannot read jsdom's versions ("Cannot read properties of undefined
// (reading '_buffer')"). Real browsers have one consistent set, so this only affects
// tests: swap in Node's versions. Node's FormData class is not importable by name,
// so take it from a FormData that Node itself produces.
const nodeFormData = await new Request("http://localhost/", {
  method: "POST",
  body: "a=1",
  headers: { "content-type": "application/x-www-form-urlencoded" },
}).formData();
Object.assign(globalThis, {
  FormData: nodeFormData.constructor,
  File: NodeFile,
  Blob: NodeBlob,
});

installIntersectionObserver();
installScrollIntoView();
installPointerCapture();

// Any request without a handler fails the test, so no test silently hits a real network.
beforeAll(() => {
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  server.resetHandlers();
  resetFake();
  resetFakePdf();
  resetUploadDraftsForTests();
  window.localStorage.clear();
  scrollIntoView.mockClear();
  resetScroll();
  cleanup();
});
afterAll(() => {
  server.close();
});
