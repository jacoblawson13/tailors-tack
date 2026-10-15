import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { fakePdf } from "../test/fakePdf";
import { error, fake, seedPatterns, seedUser, TEST_PASSWORD } from "../test/handlers";
import { scrollMiddleTo } from "../test/intersectionObserver";
import { renderRoute } from "../test/render";
import { scrollIntoView } from "../test/scroll";
import { server } from "../test/server";

vi.mock("../lib/pdf", () => import("../test/fakePdf"));

/** Sewist A, signed in, with one pattern. Returns that pattern's viewer URL. */
function seedOwnPattern(): string {
  const owner = seedUser();
  seedPatterns(1, owner.id);
  return "/patterns/2"; // The user is id 1 and the pattern id 2 in the fresh fake.
}

function seededPattern(index: number) {
  const pattern = fake.patterns[index];
  if (!pattern) {
    throw new Error(`Expected seeded pattern at index ${String(index)}.`);
  }
  return pattern;
}

describe("Pattern page", () => {
  it("shows a loading message while the pattern loads", async () => {
    const url = seedOwnPattern();
    server.use(
      http.get("*/api/v1/patterns/:id", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderRoute(url);

    expect(await screen.findByText("Loading the pattern…")).toHaveAttribute("role", "status");
  });

  it("shows the title, designer and every page of the PDF in order", async () => {
    const url = seedOwnPattern();
    fakePdf.pageCount = 24;
    renderRoute(url);

    expect(await screen.findByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(screen.getByText("by Elliott Makes")).toBeVisible();
    const pages = await screen.findAllByRole("figure");
    expect(pages).toHaveLength(24);
    expect(pages.map((page) => page.getAttribute("aria-label"))).toEqual(
      Array.from({ length: 24 }, (_, i) => `Page ${String(i + 1)} of 24`),
    );
    expect(screen.getByText("Page 1 of 24")).toBeVisible();
  });

  it("updates the page counter as she scrolls", async () => {
    const url = seedOwnPattern();
    renderRoute(url);

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    expect(screen.getByText("Page 1 of 3")).toBeVisible();

    scrollMiddleTo(third);

    expect(await screen.findByText("Page 3 of 3")).toBeVisible();
  });

  it("updates the reading progress as she scrolls", async () => {
    const url = seedOwnPattern();
    renderRoute(url);

    const progress = await screen.findByRole("progressbar", {
      name: "PDF reading progress",
    });

    expect(progress).toHaveAttribute("aria-valuenow", "33");
    expect(screen.getByText("33%")).toBeVisible();

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    scrollMiddleTo(third);

    await waitFor(() => {
      expect(progress).toHaveAttribute("aria-valuenow", "100");
    });

    expect(screen.getByLabelText("PDF progress: 100%").textContent).toContain("100%");
  });

  it("asks to save her place before signing out", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(url);

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    scrollMiddleTo(third);

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    expect(within(dialog).getByText(/page 3/i)).toBeVisible();

    await user.click(within(dialog).getByRole("button", { name: "Keep reading" }));

    expect(screen.queryByRole("dialog", { name: "Save your place?" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pattern 1" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    const reopenedDialog = await screen.findByRole("dialog", { name: "Save your place?" });
    await user.click(within(reopenedDialog).getByRole("button", { name: "Save & leave" }));

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();

    await waitFor(() => {
      expect(seededPattern(0).last_viewed_page).toBe(3);
    });
  });

  it("remembers Notes and Clip mode after signing out and back in", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    const { router } = renderRoute(url);

    const notes = await screen.findByRole("button", { name: "Notes" });
    const clipping = screen.getByRole("button", { name: "Clip an area" });

    await user.click(notes);
    await user.click(clipping);

    expect(notes).toHaveAttribute("aria-pressed", "true");
    expect(clipping).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    await user.click(within(dialog).getByRole("button", { name: "Leave" }));

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();

    await user.type(screen.getByLabelText("Username or email"), "sarah_sews");
    await user.type(screen.getByLabelText("Password"), TEST_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/Signed in as/)).toBeVisible();

    // Signing in lands on the library or, if the sign-in guard noticed the sign-out
    // first, back on the pattern; which one is a race (DECISIONS.md). Open it directly.
    await act(() => router.navigate(url));

    const reopenedNotes = await screen.findByRole("button", { name: "Notes" });
    const reopenedClipping = screen.getByRole("button", { name: "Clip an area" });

    expect(reopenedNotes).toHaveAttribute("aria-pressed", "true");
    expect(reopenedClipping).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("complementary", { name: /^Notes for page/ })).toBeVisible();
  });

  it("opens a pattern on its saved reading page", async () => {
    const url = seedOwnPattern();
    seededPattern(0).last_viewed_page = 2;

    renderRoute(url);

    const second = await screen.findByRole("figure", { name: "Page 2 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(second);
    });

    expect(screen.getByText("Page 2 of 3")).toBeVisible();
  });

  it("saves her place only when she says so, and reopens there later", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    const firstView = renderRoute(url);

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    scrollMiddleTo(third);
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();

    // Reading on is not saving.
    expect(seededPattern(0).last_viewed_page).toBeNull();

    await user.click(screen.getByRole("link", { name: "My patterns" }));
    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    expect(within(dialog).getByText(/page 3/i)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Save & leave" }));

    expect(await screen.findByRole("heading", { name: "My patterns" })).toBeVisible();
    expect(seededPattern(0).last_viewed_page).toBe(3);

    firstView.unmount();
    scrollIntoView.mockClear();

    renderRoute(url);

    const reopenedThird = await screen.findByRole("figure", { name: "Page 3 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(reopenedThird);
    });

    expect(screen.getByText("Page 3 of 3")).toBeVisible();
  });

  it("leaves without saving when she chooses Leave", async () => {
    const url = seedOwnPattern();
    seededPattern(0).last_viewed_page = 2;
    const user = userEvent.setup();
    renderRoute(url);

    scrollMiddleTo(await screen.findByRole("figure", { name: "Page 3 of 3" }));
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "My patterns" }));
    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    await user.click(within(dialog).getByRole("button", { name: "Leave" }));

    expect(await screen.findByRole("heading", { name: "My patterns" })).toBeVisible();
    expect(seededPattern(0).last_viewed_page).toBe(2);
  });

  it.each([
    { name: "the back link", control: () => screen.getByRole("button", { name: "My patterns" }) },
    { name: "My patterns", control: () => screen.getByRole("link", { name: "My patterns" }) },
    { name: "Add pattern", control: () => screen.getByRole("link", { name: "Add pattern" }) },
    {
      name: "Pattern Clipper",
      control: () => screen.getByRole("link", { name: "Pattern Clipper" }),
    },
  ])("asks to save her place before leaving through $name", async ({ control }) => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    const { router } = renderRoute(url);

    await screen.findByRole("figure", { name: "Page 1 of 3" });
    await user.click(control());

    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep reading" }));

    expect(screen.queryByRole("dialog", { name: "Save your place?" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(router.state.location.pathname).toBe(url);
    expect(seededPattern(0).last_viewed_page).toBeNull();
  });

  it("asks to save her place before the browser's back button leaves", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    const { router } = renderRoute("/patterns");

    await user.click(await screen.findByRole("link", { name: "Pattern 1" }));
    scrollMiddleTo(await screen.findByRole("figure", { name: "Page 2 of 3" }));

    await act(() => router.navigate(-1));

    const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
    expect(router.state.location.pathname).toBe(url);
    await user.click(within(dialog).getByRole("button", { name: "Save & leave" }));

    expect(await screen.findByRole("heading", { name: "My patterns" })).toBeVisible();
    expect(seededPattern(0).last_viewed_page).toBe(2);
  });

  it("keeps her page when she switches to Clips and back, without saving it", async () => {
    const url = seedOwnPattern();
    const user = userEvent.setup();
    renderRoute(url);

    scrollMiddleTo(await screen.findByRole("figure", { name: "Page 3 of 3" }));
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Clips" }));
    scrollIntoView.mockClear();
    await user.click(screen.getByRole("button", { name: "PDF" }));

    const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(third);
    });
    expect(screen.queryByRole("dialog", { name: "Save your place?" })).not.toBeInTheDocument();
    expect(seededPattern(0).last_viewed_page).toBeNull();
  });

  describe("when the app closes without saving", () => {
    function closeTab() {
      window.dispatchEvent(new Event("pagehide"));
    }

    async function readToPage3() {
      scrollMiddleTo(await screen.findByRole("figure", { name: "Page 3 of 3" }));
      expect(await screen.findByText("Page 3 of 3")).toBeVisible();
      // Let the pattern page take in the new page before the app "closes".
      await act(async () => {});
    }

    it("offers the page she was on next time, and goes there without saving it", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      const firstView = renderRoute(url);
      await readToPage3();
      closeTab();
      firstView.unmount();
      scrollIntoView.mockClear();

      renderRoute(url);

      const dialog = await screen.findByRole("dialog", { name: "Pick up where you left off?" });
      expect(within(dialog).getByText(/You were on page 3/)).toBeVisible();
      expect(screen.queryByRole("figure", { name: "Page 1 of 3" })).not.toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Go to page 3" }));

      const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
      await waitFor(() => {
        expect(scrollIntoView.mock.contexts).toContain(third);
      });
      expect(screen.getByText("Page 3 of 3")).toBeVisible();
      expect(seededPattern(0).last_viewed_page).toBeNull();
    });

    it("stays on the saved page when she says so, and doesn't ask again", async () => {
      const url = seedOwnPattern();
      seededPattern(0).last_viewed_page = 2;
      const user = userEvent.setup();
      const firstView = renderRoute(url);
      await readToPage3();
      closeTab();
      firstView.unmount();

      const secondView = renderRoute(url);
      const dialog = await screen.findByRole("dialog", { name: "Pick up where you left off?" });
      await user.click(within(dialog).getByRole("button", { name: "Stay on page 2" }));
      expect(await screen.findByText("Page 2 of 3")).toBeVisible();
      secondView.unmount();

      renderRoute(url);
      expect(await screen.findByText("Page 2 of 3")).toBeVisible();
      expect(
        screen.queryByRole("dialog", { name: "Pick up where you left off?" }),
      ).not.toBeInTheDocument();
    });

    it("remembers the page when the tab is hidden, as Safari on the iPad may close it", async () => {
      const url = seedOwnPattern();
      const firstView = renderRoute(url);
      await readToPage3();

      const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      visibility.mockRestore();
      firstView.unmount();

      renderRoute(url);
      expect(
        await screen.findByRole("dialog", { name: "Pick up where you left off?" }),
      ).toBeVisible();
    });

    it("doesn't ask when she closed the app on her saved page", async () => {
      const url = seedOwnPattern();
      seededPattern(0).last_viewed_page = 2;
      const firstView = renderRoute(url);
      expect(await screen.findByText("Page 2 of 3")).toBeVisible();
      closeTab();
      firstView.unmount();

      renderRoute(url);
      expect(await screen.findByText("Page 2 of 3")).toBeVisible();
      expect(
        screen.queryByRole("dialog", { name: "Pick up where you left off?" }),
      ).not.toBeInTheDocument();
    });

    it("forgets the page once she answers the leave prompt", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      const firstView = renderRoute(url);
      await readToPage3();
      // She switches apps, comes back, and then leaves properly.
      closeTab();
      await user.click(screen.getByRole("button", { name: "My patterns" }));
      const dialog = await screen.findByRole("dialog", { name: "Save your place?" });
      await user.click(within(dialog).getByRole("button", { name: "Leave" }));
      expect(await screen.findByRole("heading", { name: "My patterns" })).toBeVisible();
      firstView.unmount();

      renderRoute(url);
      expect(await screen.findByText("Page 1 of 3")).toBeVisible();
      expect(
        screen.queryByRole("dialog", { name: "Pick up where you left off?" }),
      ).not.toBeInTheDocument();
    });

    it("has the browser warn before closing only while her page is unsaved", async () => {
      const url = seedOwnPattern();
      renderRoute(url);
      expect(await screen.findByText("Page 1 of 3")).toBeVisible();

      const onSavedPage = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(onSavedPage);
      expect(onSavedPage.defaultPrevented).toBe(false);

      await readToPage3();
      const onUnsavedPage = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(onUnsavedPage);
      expect(onUnsavedPage.defaultPrevented).toBe(true);
    });
  });

  it("keeps reading positions separate for different patterns", async () => {
    const owner = seedUser();
    seedPatterns(2, owner.id);

    seededPattern(0).last_viewed_page = 2;
    seededPattern(1).last_viewed_page = 3;

    const firstView = renderRoute("/patterns/2");

    const firstSavedPage = await screen.findByRole("figure", { name: "Page 2 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(firstSavedPage);
    });

    expect(screen.getByText("Page 2 of 3")).toBeVisible();

    firstView.unmount();
    scrollIntoView.mockClear();

    renderRoute("/patterns/3");

    const secondSavedPage = await screen.findByRole("figure", { name: "Page 3 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(secondSavedPage);
    });

    expect(screen.getByText("Page 3 of 3")).toBeVisible();
  });

  it("keeps reading positions separate for different users", async () => {
    const sewistA = seedUser({ signedIn: false, username: "sewist_a" });
    seedPatterns(1, sewistA.id);
    seededPattern(0).last_viewed_page = 2;

    const sewistB = seedUser({ username: "sewist_b" });
    seedPatterns(1, sewistB.id);
    seededPattern(1).last_viewed_page = 3;

    const sewistBPatternId = seededPattern(1).id;
    const sewistApatternId = seededPattern(0).id;

    const sewistBView = renderRoute(`/patterns/${String(sewistBPatternId)}`);

    const sewistBPage = await screen.findByRole("figure", { name: "Page 3 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(sewistBPage);
    });

    expect(screen.getByText("Page 3 of 3")).toBeVisible();

    sewistBView.unmount();
    scrollIntoView.mockClear();

    fake.signedInUserId = sewistA.id;
    renderRoute(`/patterns/${String(sewistApatternId)}`);

    const sewistAPage = await screen.findByRole("figure", { name: "Page 2 of 3" });

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(sewistAPage);
    });

    expect(screen.getByText("Page 2 of 3")).toBeVisible();
  });

  it("says another user's pattern is not found, and never shows it", async () => {
    const other = seedUser({ signedIn: false, username: "sewist_a" });
    seedPatterns(1, other.id);
    seedUser({ username: "sewist_b" });
    renderRoute("/patterns/2");

    expect(await screen.findByRole("heading", { name: "Pattern not found" })).toBeVisible();
    expect(screen.queryByText("Pattern 1")).not.toBeInTheDocument();
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to my patterns" })).toHaveAttribute(
      "href",
      "/patterns",
    );
  });

  it.each(["0", "abc", "1.5"])("treats the address /patterns/%s as not found", async (id) => {
    seedUser();
    renderRoute(`/patterns/${id}`);

    expect(await screen.findByRole("heading", { name: "Pattern not found" })).toBeVisible();
  });

  it("sends a signed-out visitor to sign in", async () => {
    renderRoute("/patterns/2");

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
  });

  it("shows an error with a retry that works when the pattern fails to load", async () => {
    const url = seedOwnPattern();
    let fail = true;
    server.use(
      http.get("*/api/v1/patterns/:id", () => {
        if (fail) return error(500, "server_error", "The server failed.");
        return undefined;
      }),
    );
    const user = userEvent.setup();
    renderRoute(url);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t load this pattern. The server failed.");

    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Pattern 1" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows an error with a retry that works when the PDF fails to download", async () => {
    const url = seedOwnPattern();
    let fail = true;
    server.use(
      http.get("*/api/v1/patterns/:id/file", () => {
        if (fail) return error(503, "service_unavailable", "Pattern Clipper is restarting.");
        return undefined;
      }),
    );
    const user = userEvent.setup();
    renderRoute(url);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t download the PDF. Pattern Clipper is restarting.");
    expect(screen.getByRole("heading", { name: "Pattern 1" })).toBeVisible();

    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findAllByRole("figure")).toHaveLength(3);
  });

  it("explains when the PDF cannot be opened, and tries again on request", async () => {
    const url = seedOwnPattern();
    fakePdf.failToOpen = true;
    const user = userEvent.setup();
    renderRoute(url);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t open this PDF. It may be damaged");
    expect(fakePdf.opened).toBe(1);

    fakePdf.failToOpen = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findAllByRole("figure")).toHaveLength(3);
    expect(fakePdf.opened).toBe(2);
  });

  it("marks a single page that cannot be shown and keeps the others", async () => {
    const url = seedOwnPattern();
    fakePdf.brokenPages = new Set([2]);
    renderRoute(url);

    const second = await screen.findByRole("figure", { name: "Page 2 of 3" });
    expect(await within(second).findByRole("alert")).toHaveTextContent("Page 2 couldn’t be shown.");
    const first = screen.getByRole("figure", { name: "Page 1 of 3" });
    expect(within(first).queryByRole("alert")).not.toBeInTheDocument();
  });

  describe("zoom", () => {
    it("zooms in and out in steps, and returns to the page's full width", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      renderRoute(url);

      const first = await screen.findByRole("figure", { name: "Page 1 of 3" });
      const zoom = screen.getByRole("group", { name: "Zoom" });
      expect(within(zoom).getByText("100%")).toBeVisible();
      expect(first).toHaveStyle({ width: "100%" });
      expect(screen.getByRole("button", { name: "Fit width" })).toBeDisabled();

      await user.click(screen.getByRole("button", { name: "Zoom in" }));
      expect(within(zoom).getByText("125%")).toBeVisible();
      expect(first).toHaveStyle({ width: "125%" });

      await user.click(screen.getByRole("button", { name: "Zoom out" }));
      await user.click(screen.getByRole("button", { name: "Zoom out" }));
      expect(within(zoom).getByText("75%")).toBeVisible();
      expect(first).toHaveStyle({ width: "75%" });

      await user.click(screen.getByRole("button", { name: "Fit width" }));
      expect(within(zoom).getByText("100%")).toBeVisible();
      expect(first).toHaveStyle({ width: "100%" });
    });

    it("stops at 300% and at 50%", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      renderRoute(url);
      await screen.findByRole("figure", { name: "Page 1 of 3" });
      const zoomIn = screen.getByRole("button", { name: "Zoom in" });
      const zoomOut = screen.getByRole("button", { name: "Zoom out" });

      for (let i = 0; i < 5; i++) await user.click(zoomIn);
      expect(screen.getByText("300%")).toBeVisible();
      expect(zoomIn).toBeDisabled();
      expect(zoomOut).toBeEnabled();

      await user.click(screen.getByRole("button", { name: "Fit width" }));
      for (let i = 0; i < 2; i++) await user.click(zoomOut);
      expect(screen.getByText("50%")).toBeVisible();
      expect(zoomOut).toBeDisabled();
      expect(zoomIn).toBeEnabled();
    });

    it("keeps her on the page she was reading", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      renderRoute(url);
      const third = await screen.findByRole("figure", { name: "Page 3 of 3" });
      scrollMiddleTo(third);
      // She is reading page 3 before she zooms.
      expect(await screen.findByText("Page 3 of 3")).toBeVisible();

      await user.click(screen.getByRole("button", { name: "Zoom in" }));

      expect(scrollIntoView.mock.contexts).toEqual([third]);
      expect(screen.getByText("Page 3 of 3")).toBeVisible();
    });
  });

  describe("more, on a phone", () => {
    it("folds Go to page and zoom behind More, which says whether they are open", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      renderRoute(url);
      const more = await screen.findByRole("button", { name: "More" });

      // The fold itself is CSS (hidden below tablet width), which jsdom does not apply,
      // so this checks what assistive technology is told about it.
      expect(more).toHaveAttribute("aria-expanded", "false");
      const folded = document.getElementById(more.getAttribute("aria-controls") ?? "");
      expect(folded).toContainElement(screen.getByLabelText("Go to page"));
      expect(folded).toContainElement(screen.getByRole("button", { name: "Zoom in" }));

      await user.click(more);

      expect(more).toHaveAttribute("aria-expanded", "true");
    });
  });

  describe("go to page", () => {
    it("jumps to the page she types", async () => {
      const url = seedOwnPattern();
      fakePdf.pageCount = 24;
      const user = userEvent.setup();
      renderRoute(url);
      const target = await screen.findByRole("figure", { name: "Page 17 of 24" });

      await user.type(screen.getByLabelText("Go to page"), "17{Enter}");

      expect(scrollIntoView.mock.contexts).toEqual([target]);
      expect(screen.getByText("Page 17 of 24")).toBeVisible();
      expect(screen.getByLabelText("Go to page")).toHaveValue("");
    });

    it.each([
      ["0", "This pattern has 24 pages. Enter a number from 1 to 24."],
      ["25", "This pattern has 24 pages. Enter a number from 1 to 24."],
      ["abc", "Page numbers are whole numbers. Enter a number from 1 to 24."],
      ["2.5", "Page numbers are whole numbers. Enter a number from 1 to 24."],
      ["-3", "Page numbers are whole numbers. Enter a number from 1 to 24."],
      [" ", "Enter a page number. Enter a number from 1 to 24."],
    ])("refuses %j, explains why, and stays put", async (typed, message) => {
      const url = seedOwnPattern();
      fakePdf.pageCount = 24;
      const user = userEvent.setup();
      renderRoute(url);
      await screen.findAllByRole("figure");
      const box = screen.getByLabelText("Go to page");

      await user.type(box, typed);
      await user.click(screen.getByRole("button", { name: "Go" }));

      expect(box).toHaveAccessibleDescription(expect.stringContaining(message));
      expect(box).toBeInvalid();
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(screen.getByText("Page 1 of 24")).toBeVisible();
    });

    it("explains a one-page pattern has only page 1", async () => {
      const url = seedOwnPattern();
      fakePdf.pageCount = 1;
      const user = userEvent.setup();
      renderRoute(url);
      await screen.findAllByRole("figure");

      await user.type(screen.getByLabelText("Go to page"), "2{Enter}");

      expect(screen.getByLabelText("Go to page")).toHaveAccessibleDescription(
        expect.stringContaining("This pattern has only 1 page."),
      );
    });

    it("clears the message once she enters a valid page", async () => {
      const url = seedOwnPattern();
      const user = userEvent.setup();
      renderRoute(url);
      await screen.findAllByRole("figure");
      const box = screen.getByLabelText("Go to page");

      await user.type(box, "9{Enter}");
      expect(box).toBeInvalid();

      await user.clear(box);
      await user.type(box, "2{Enter}");

      expect(box).toBeValid();
      expect(box).not.toHaveAccessibleDescription();
      expect(screen.getByText("Page 2 of 3")).toBeVisible();
    });
  });
});
