import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { fake, seedPatterns, seedUser, TEST_PASSWORD } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

describe("signing in and out", () => {
  it("does not show the previous account's saved tags while another account loads", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    const pattern = fake.patterns[0];
    if (!pattern) throw new Error("Missing seeded pattern");
    pattern.designer_tags = ["Private studio tag"];
    seedUser({ signedIn: false, username: "other_reader" });
    const user = userEvent.setup();
    renderRoute("/patterns/new");
    await user.click(await screen.findByRole("button", { name: /Tags and projects/ }));
    expect(await screen.findByRole("checkbox", { name: "Private studio tag" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByRole("heading", { name: "Sign in" });
    server.use(
      http.get("*/api/v1/patterns/designer-tags", async () => {
        await delay("infinite");
        return HttpResponse.json({ items: [], total: 0, page: 1, page_size: 100 });
      }),
    );
    await user.type(screen.getByLabelText("Username or email"), "other_reader");
    await user.type(screen.getByLabelText("Password"), TEST_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("heading", { name: "Pattern Library" });
    await user.click(
      within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", {
        name: "Upload",
      }),
    );
    await screen.findByRole("heading", { name: "Upload" });
    // Open the folded section, so a hidden tag can't pass this check by accident.
    await user.click(screen.getByRole("button", { name: /Tags and projects/ }));
    expect(screen.getByLabelText("Custom Designer Tag")).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "Private studio tag" })).not.toBeInTheDocument();
  });

  it("does not reopen the former reader's pattern for another account", async () => {
    const owner = seedUser();
    seedPatterns(1, owner.id);
    seedUser({ signedIn: false, username: "other_reader" });
    const user = userEvent.setup();
    renderRoute("/patterns/2");
    expect(await screen.findByRole("heading", { name: "Pattern 1" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
    await user.type(screen.getByLabelText("Username or email"), "other_reader");
    await user.type(screen.getByLabelText("Password"), TEST_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Pattern Library" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Pattern 1" })).not.toBeInTheDocument();
  });

  it("sends a signed-out visitor from the library to sign in", async () => {
    renderRoute("/patterns");

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Pattern Library" })).not.toBeInTheDocument();
  });

  it("opens the library at / when signed in", async () => {
    seedUser();
    renderRoute("/");

    expect(await screen.findByRole("heading", { name: "Pattern Library" })).toBeVisible();
  });

  it("shows a status message while checking the session", async () => {
    server.use(
      http.get("*/api/v1/users/me", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderRoute("/patterns");

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Checking whether you are signed in…",
    );
  });

  it("offers a retry if the server can't be reached, and the retry works", async () => {
    seedUser();
    let fail = true;
    server.use(http.get("*/api/v1/users/me", () => (fail ? HttpResponse.error() : undefined)));
    const user = userEvent.setup();
    renderRoute("/patterns");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn’t reach Tailor’s Tack.");

    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Pattern Library" })).toBeVisible();
  });

  it("signs out and returns to the sign-in page", async () => {
    seedUser();
    const user = userEvent.setup();
    renderRoute("/patterns");
    await screen.findByRole("heading", { name: "Pattern Library" });

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
    expect(screen.queryByText(/Signed in as/)).not.toBeInTheDocument();
    expect(fake.signedInUserId).toBeNull();
  });

  it("tells her if signing out failed, and keeps her signed in", async () => {
    seedUser();
    server.use(http.delete("*/api/v1/sessions/current", () => HttpResponse.error()));
    const user = userEvent.setup();
    renderRoute("/patterns");
    await screen.findByRole("heading", { name: "Pattern Library" });

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t reach Tailor’s Tack.");
    expect(screen.getByText("Signed in as sarah_sews")).toBeVisible();
  });

  it("shows a not-found page for unknown URLs", async () => {
    const user = userEvent.setup();
    seedUser();
    renderRoute("/no-such-page");

    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeVisible();
    await user.click(screen.getByRole("link", { name: "Go to the home page" }));
    expect(await screen.findByRole("heading", { name: "Pattern Library" })).toBeVisible();
  });
});
