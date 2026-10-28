import { Navigate, Outlet, useLocation } from "react-router";

import { useCurrentUser } from "../api/queries";
import { Button } from "./Button";

export interface FromState {
  from?: string;
  ownerId?: number;
}

function CheckingSignIn() {
  return (
    <p role="status" className="text-muted">
      Checking whether you are signed in…
    </p>
  );
}

function CouldNotCheck({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <p>We couldn’t reach Tailor’s Tack. Check your connection and try again.</p>
      <Button variant="secondary" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

/** Pages behind this need a signed-in user. Anyone else goes to sign in, then comes back. */
export function RequireAuth() {
  const location = useLocation();
  const { data: user, isPending, isError, refetch } = useCurrentUser();

  if (isPending) return <CheckingSignIn />;
  if (isError) return <CouldNotCheck retry={() => void refetch()} />;
  if (!user) {
    const state: FromState = { from: location.pathname + location.search };
    return <Navigate to="/sign-in" replace state={state} />;
  }
  return <Outlet />;
}

/**
 * Sign-in and sign-up make no sense when already signed in. This also runs the
 * moment sign-in succeeds, so it must honor where she was originally headed.
 */
export function PublicOnly() {
  const location = useLocation();
  const state = location.state as FromState | null;
  const { data: user, isPending } = useCurrentUser();

  if (isPending) return <CheckingSignIn />;
  if (user) {
    const matchesOriginalReader = state?.ownerId === undefined || state.ownerId === user.id;
    const from = matchesOriginalReader ? (state?.from ?? "/patterns") : "/patterns";
    return <Navigate to={from} replace />;
  }
  return <Outlet />;
}
