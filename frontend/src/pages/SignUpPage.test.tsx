import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { seedUser } from "../test/handlers";
import { renderRoute } from "../test/render";
import { server } from "../test/server";

interface Values {
  username?: string;
  email?: string;
  password?: string;
}

async function fillAndSubmit({
  username = "new_sewist",
  email = "new@example.com",
  password = "knit2purl2!",
}: Values) {
  const user = userEvent.setup();
  if (username) await user.type(screen.getByLabelText("Username"), username);
  if (email) await user.type(screen.getByLabelText("Email"), email);
  if (password) await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Create account" }));
}

async function openPage() {
  renderRoute("/sign-up");
  await screen.findByRole("heading", { name: "Create your account" });
}

describe("Sign up page", () => {
  it("creates the account, signs her in, and opens her empty library", async () => {
    await openPage();

    await fillAndSubmit({});

    expect(await screen.findByRole("heading", { name: "Your library is empty" })).toBeVisible();
    expect(screen.getByText("Signed in as new_sewist")).toBeVisible();
  });

  it("explains the password rules before she types", async () => {
    await openPage();

    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      "Include a letter, a number, and a special character such as ! or #.",
    );
  });

  it.each([
    ["", "Enter a username."],
    ["ab", "Username must be 3 to 30 characters, using only letters, numbers, _ . or -."],
    ["sarah@home", "Username must be 3 to 30 characters, using only letters, numbers, _ . or -."],
  ])("rejects username %j with a message on the username input", async (username, message) => {
    await openPage();

    await fillAndSubmit({ username });

    const input = screen.getByLabelText("Username");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(input).toHaveFocus();
  });

  it.each([
    ["", "Enter your email address."],
    ["sarah.example.com", "Enter a valid email address, like name@example.com."],
  ])("rejects email %j with a message on the email input", async (email, message) => {
    await openPage();

    await fillAndSubmit({ email });

    const input = screen.getByLabelText("Email");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(expect.stringContaining(message));
  });

  it.each([
    ["12345!", "Password must include a letter."],
    ["knitting!", "Password must include a number."],
    ["knit2purl2", "Password must include a special character."],
    ["knit 2 purl", "Password must include a special character."],
  ])("rejects password %j with a message on the password input", async (password, message) => {
    await openPage();

    await fillAndSubmit({ password });

    const input = screen.getByLabelText("Password");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(expect.stringContaining(message));
  });

  it("accepts a short password that meets the rules (no minimum length)", async () => {
    await openPage();

    await fillAndSubmit({ password: "a1!" });

    expect(await screen.findByRole("heading", { name: "Pattern Library" })).toBeVisible();
  });

  it("puts a taken username (409) on the username input", async () => {
    seedUser({ signedIn: false, username: "new_sewist" });
    await openPage();

    await fillAndSubmit({ username: "New_Sewist" });

    const input = await screen.findByLabelText("Username");
    await vi.waitFor(() => {
      expect(input).toHaveAccessibleDescription(
        expect.stringContaining("The username 'New_Sewist' is already taken."),
      );
    });
    expect(input).toBeInvalid();
    expect(input).toHaveFocus();
  });

  it("puts a taken email (409) on the email input", async () => {
    server.use(
      http.post("*/api/v1/users", () =>
        HttpResponse.json(
          { code: "email_taken", detail: "An account with that email already exists." },
          { status: 409 },
        ),
      ),
    );
    await openPage();

    await fillAndSubmit({});

    const input = screen.getByLabelText("Email");
    await vi.waitFor(() => {
      expect(input).toHaveAccessibleDescription(
        expect.stringContaining("An account with that email already exists."),
      );
    });
  });

  it("shows unexpected server errors at the top of the form", async () => {
    server.use(http.post("*/api/v1/users", () => HttpResponse.error()));
    await openPage();

    await fillAndSubmit({});

    expect(await screen.findByRole("alert")).toHaveTextContent("Problem:");
  });
});
