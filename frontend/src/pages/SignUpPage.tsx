import { useRef, useState, type SubmitEvent } from "react";
import { Link } from "react-router";

import { ApiError, errorMessage } from "../api/client";
import { useSignUp } from "../api/queries";
import { Alert } from "../components/Alert";
import { Button } from "../components/Button";
import { TextField } from "../components/TextField";
import { useFocusFirstInvalid } from "../lib/focus";
import {
  hasErrors,
  validateEmail,
  validateNewPassword,
  validateUsername,
  type FieldErrors,
} from "../lib/validation";

type Field = "username" | "email" | "password";

/** Server error codes that belong next to a specific field instead of at the top of the form. */
const FIELD_FOR_CODE: Record<string, Field> = {
  username_taken: "username",
  email_taken: "email",
};

export function SignUpPage() {
  const signUp = useSignUp();
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  const [formError, setFormError] = useState<string | null>(null);

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    setFormError(null);
    const found: FieldErrors<Field> = {
      username: validateUsername(username),
      email: validateEmail(email),
      password: validateNewPassword(password),
    };
    setErrors(found);
    if (hasErrors(found)) {
      focusFirstInvalid();
      return;
    }
    // On success the cached user changes and <PublicOnly> redirects to the library.
    signUp.mutate(
      { username: username.trim(), email: email.trim(), password },
      {
        onError: (error) => {
          const field = error instanceof ApiError ? FIELD_FOR_CODE[error.code] : undefined;
          if (field) {
            setErrors({ [field]: error.message });
            focusFirstInvalid();
          } else {
            setFormError(errorMessage(error));
          }
        },
      },
    );
  }

  return (
    <section aria-labelledby="sign-up-heading" className="mx-auto max-w-md">
      <h1 id="sign-up-heading" className="text-2xl font-semibold">
        Create your account
      </h1>
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="mt-6 space-y-5">
        {formError && <Alert>{formError}</Alert>}
        <TextField
          label="Username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          hint="3 to 30 characters: letters, numbers, _ . or -"
          value={username}
          error={errors.username}
          onChange={(e) => {
            setUsername(e.target.value);
          }}
        />
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          error={errors.email}
          onChange={(e) => {
            setEmail(e.target.value);
          }}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint="Include a letter, a number, and a special character such as ! or #."
          value={password}
          error={errors.password}
          onChange={(e) => {
            setPassword(e.target.value);
          }}
        />
        <Button type="submit" disabled={signUp.isPending} className="w-full">
          {signUp.isPending ? "Creating account…" : "Create account"}
        </Button>
      </form>
      <p className="mt-6">
        Already have an account?{" "}
        <Link to="/sign-in" className="text-thread underline">
          Sign in
        </Link>
      </p>
    </section>
  );
}
