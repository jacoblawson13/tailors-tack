import { useRef, useState, type SubmitEvent } from "react";
import { Link } from "react-router";

import { errorMessage } from "../api/client";
import { useSignIn } from "../api/queries";
import { Alert } from "../components/Alert";
import { Button } from "../components/Button";
import { TextField } from "../components/TextField";
import { useFocusFirstInvalid } from "../lib/focus";
import { hasErrors, validateRequired, type FieldErrors } from "../lib/validation";

type Field = "identifier" | "password";

export function SignInPage() {
  const signIn = useSignIn();
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstInvalid = useFocusFirstInvalid(formRef);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors<Field>>({});

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    const found: FieldErrors<Field> = {
      identifier: validateRequired(identifier, "Enter your username or email."),
      password: validateRequired(password, "Enter your password."),
    };
    setErrors(found);
    if (hasErrors(found)) {
      focusFirstInvalid();
      return;
    }
    // On success the cached user changes and <PublicOnly> redirects to `from`.
    signIn.mutate({ identifier: identifier.trim(), password });
  }

  return (
    <section aria-labelledby="sign-in-heading" className="mx-auto max-w-md">
      <h1 id="sign-in-heading" className="text-2xl font-semibold">
        Sign in
      </h1>
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="mt-6 space-y-5">
        {signIn.isError && <Alert>{errorMessage(signIn.error)}</Alert>}
        <TextField
          label="Username or email"
          name="identifier"
          autoComplete="username"
          autoCapitalize="none"
          value={identifier}
          error={errors.identifier}
          onChange={(e) => {
            setIdentifier(e.target.value);
          }}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          error={errors.password}
          onChange={(e) => {
            setPassword(e.target.value);
          }}
        />
        <Button type="submit" disabled={signIn.isPending} className="w-full">
          {signIn.isPending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <p className="mt-6">
        New here?{" "}
        <Link to="/sign-up" className="text-thread underline">
          Create an account
        </Link>
      </p>
    </section>
  );
}
