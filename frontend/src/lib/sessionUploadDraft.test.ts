import {
  forgetUploadDraft,
  readUploadDraft,
  rememberUploadDraft,
  resetUploadDraftsForTests,
  type UploadDraft,
} from "./sessionUploadDraft";

function draft(title: string): UploadDraft {
  return {
    title,
    designer: "Mira",
    designerTags: ["PDF"],
    customTag: "",
    files: [new File(["PDF"], "pattern.pdf", { type: "application/pdf" })],
    errors: {},
    formError: null,
  };
}

beforeEach(() => {
  resetUploadDraftsForTests();
});

describe("unsent uploads stay private to one signed-in account", () => {
  it("restores the exact draft, including the unsubmitted file, only for its owner", () => {
    const original = draft("Evening jacket");
    rememberUploadDraft(11, original);
    expect(readUploadDraft(11)).toBe(original);
    expect(readUploadDraft(12)).toBeUndefined();
  });

  it("never saves, retrieves, or deletes a draft without a verified owner", () => {
    rememberUploadDraft(11, draft("Owned"));
    rememberUploadDraft(undefined, draft("Anonymous"));
    expect(readUploadDraft(undefined)).toBeUndefined();
    forgetUploadDraft(undefined);
    expect(readUploadDraft(11)?.title).toBe("Owned");
  });

  it("replaces an owner's earlier draft and forgets only that owner's data", () => {
    rememberUploadDraft(11, draft("First"));
    rememberUploadDraft(12, draft("Different account"));
    rememberUploadDraft(11, draft("Updated"));
    expect(readUploadDraft(11)?.title).toBe("Updated");
    forgetUploadDraft(11);
    expect(readUploadDraft(11)).toBeUndefined();
    expect(readUploadDraft(12)?.title).toBe("Different account");
  });

  it("clears all transient drafts when tests reset the tab state", () => {
    rememberUploadDraft(11, draft("One"));
    rememberUploadDraft(12, draft("Two"));
    resetUploadDraftsForTests();
    expect(readUploadDraft(11)).toBeUndefined();
    expect(readUploadDraft(12)).toBeUndefined();
  });
});
