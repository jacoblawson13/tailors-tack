import { Link, NavLink, Outlet, useNavigate } from "react-router";

import { errorMessage } from "../api/client";
import { useCurrentUser, useSignOut } from "../api/queries";

const navLink = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-md px-3 ${isActive ? "font-semibold underline underline-offset-4" : ""}`;

export function Layout() {
  const { data: user } = useCurrentUser();
  const signOut = useSignOut();
  const navigate = useNavigate();

  return (
    <div className="min-h-dvh">
      <header className="border-b border-ink/10 bg-white/60">
        <nav
          aria-label="Main"
          className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2"
        >
          <Link to="/" className="mr-auto inline-flex min-h-11 items-center text-lg font-semibold">
            <span aria-hidden="true" className="mr-2 text-thread">
              ✂
            </span>
            Pattern Clipper
          </Link>
          {user && (
            <>
              <NavLink to="/patterns" end className={navLink}>
                My patterns
              </NavLink>
              <NavLink to="/patterns/new" className={navLink}>
                Add pattern
              </NavLink>
              <span className="px-2 text-sm text-muted">Signed in as {user.username}</span>
              <button
                type="button"
                className="inline-flex min-h-11 items-center rounded-md border border-ink/30 bg-white px-3"
                disabled={signOut.isPending}
                onClick={() => {
                  signOut.mutate(undefined, {
                    onSuccess: () => void navigate("/sign-in", { replace: true }),
                  });
                }}
              >
                {signOut.isPending ? "Signing out…" : "Sign out"}
              </button>
            </>
          )}
        </nav>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">
        {signOut.isError && (
          <p role="alert" className="mb-4">
            {errorMessage(signOut.error)}
          </p>
        )}
        <Outlet />
      </main>
    </div>
  );
}
