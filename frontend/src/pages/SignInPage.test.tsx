import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw";

import { error, seedUser, TEST_PASSWORD } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

async function fillAndSubmit(identifier: string, password: string) {
  const user = userEvent.setup();
  if (identifier) await user.type(screen.getByLabelText("Username or email"), identifier);
  if (password) await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("Sign in page", () => {
  it.each([
    ["username", "sarah_sews"],
    ["email", "sarah_sews@example.com"],
  ])("signs in with %s and opens the library", async (_kind, identifier) => {
    seedUser({ signedIn: false });
    renderRoute("/sign-in");
    await screen.findByRole("heading", { name: "Sign in" });

    await fillAndSubmit(identifier, TEST_PASSWORD);

    expect(await screen.findByRole("heading", { name: "Pattern Library" })).toBeVisible();
    expect(screen.getByText("Signed in as sarah_sews")).toBeVisible();
  });

  it("returns her to the page she originally asked for", async () => {
    seedUser({ signedIn: false });
    renderRoute("/patterns/new");
    await screen.findByRole("heading", { name: "Sign in" });

    await fillAndSubmit("sarah_sews", TEST_PASSWORD);

    expect(await screen.findByRole("heading", { name: "Upload" })).toBeVisible();
  });

  it("shows the server's message when the password is wrong", async () => {
    seedUser({ signedIn: false });
    renderRoute("/sign-in");
    await screen.findByRole("heading", { name: "Sign in" });

    await fillAndSubmit("sarah_sews", "wrong1!");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Username, email, or password is incorrect.",
    );
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });

  it("requires a username or email, tied to that input", async () => {
    renderRoute("/sign-in");
    await screen.findByRole("heading", { name: "Sign in" });

    await fillAndSubmit("", TEST_PASSWORD);

    const input = screen.getByLabelText("Username or email");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(
      expect.stringContaining("Enter your username or email."),
    );
    expect(input).toHaveFocus();
  });

  it("requires a password, tied to that input", async () => {
    renderRoute("/sign-in");
    await screen.findByRole("heading", { name: "Sign in" });

    await fillAndSubmit("sarah_sews", "");

    const input = screen.getByLabelText("Password");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(expect.stringContaining("Enter your password."));
  });

  it("shows a general error if the server fails unexpectedly", async () => {
    server.use(
      http.post("*/api/v1/sessions", () => error(500, "server_error", "The server failed.")),
    );
    renderRoute("/sign-in");
    await screen.findByRole("heading", { name: "Sign in" });

    await fillAndSubmit("sarah_sews", TEST_PASSWORD);

    expect(await screen.findByRole("alert")).toHaveTextContent("The server failed.");
  });

  it("sends an already-signed-in user straight to the library", async () => {
    seedUser();
    renderRoute("/sign-in");

    expect(await screen.findByRole("heading", { name: "Pattern Library" })).toBeVisible();
  });
});
