import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { Button } from "./Button";
import { SignOutGuardContext, type SignOutHandler } from "./SignOutGuard";

import { errorMessage } from "../api/client";
import { queryKeys, useAutomaticOfflineLibrary, useCurrentUser, useSignOut } from "../api/queries";
import { useOnlineStatus } from "../lib/useOnlineStatus";

const navLink = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-10 shrink-0 items-center rounded-control px-3 text-sm font-medium transition-colors ${
    isActive
      ? "bg-thread text-white shadow-sm underline decoration-2 underline-offset-4"
      : "text-ink hover:bg-wash"
  }`;

export function Layout() {
  const { data: user } = useCurrentUser();
  const signOut = useSignOut();
  const online = useOnlineStatus();
  const location = useLocation();
  const reading = /^\/patterns\/[1-9]\d*$/.test(location.pathname);
  const offlineLibrary = useAutomaticOfflineLibrary(
    user?.id,
    Boolean(user && online && !reading && !signOut.isPending),
    location.key,
  );
  const queryClient = useQueryClient();
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) {
      // An offline identity is provisional. Revalidate it against the server
      // when the network returns before allowing further online work.
      void queryClient.invalidateQueries({ queryKey: queryKeys.currentUser });
      void queryClient.invalidateQueries({ queryKey: queryKeys.patterns });
    }
    wasOnline.current = online;
  }, [online, queryClient]);
  const signOutHandlerRef = useRef<SignOutHandler | null>(null);

  const registerSignOutHandler = useCallback((handler: SignOutHandler | null) => {
    signOutHandlerRef.current = handler;
  }, []);
  const shellRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const header = headerRef.current;

    if (!shell || !header) return;

    const updateHeaderHeight = () => {
      // On a phone the header scrolls away with the page (it is not sticky there), so
      // the bars that stick below it stick to the very top instead.
      const sticks = getComputedStyle(header).position === "sticky";
      const height = sticks ? header.offsetHeight : 0;
      shell.style.setProperty("--app-header-height", `${String(height)}px`);
    };

    updateHeaderHeight();
    // Turning a phone or resizing a window can cross the width where the header sticks.
    window.addEventListener("resize", updateHeaderHeight);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateHeaderHeight);
    observer?.observe(header);

    return () => {
      window.removeEventListener("resize", updateHeaderHeight);
      observer?.disconnect();
    };
  }, []);

  return (
    <SignOutGuardContext.Provider value={registerSignOutHandler}>
      <div ref={shellRef} className="min-h-dvh [--app-header-height:61px]">
        <header
          ref={headerRef}
          className="relative z-50 border-b border-ink/10 bg-white/95 backdrop-blur sm:sticky sm:top-0"
        >
          <nav
            aria-label="Main"
            className="mx-auto grid w-full max-w-[100rem] grid-cols-[1fr_auto] items-center gap-x-2 gap-y-0.5 px-4 py-1 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-x-3 sm:px-6 xl:px-8"
          >
            <Link
              to="/"
              className="col-start-1 row-start-1 inline-flex min-h-11 min-w-0 items-center gap-2 font-display text-sm font-semibold uppercase tracking-wide sm:text-base"
            >
              <img
                src="/tailors-tac-mark.png"
                alt=""
                width={36}
                height={36}
                className="size-7 shrink-0 sm:size-8"
              />
              <span className="whitespace-nowrap">
                <span className="text-navy">Tailor’s</span> <span className="text-sky">Tack</span>
              </span>
            </Link>
            {user && (
              <>
                {/* Library stays available offline; the other destinations require the server. */}
                <div className="col-span-2 row-start-2 flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap border-t border-line py-0.5 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:justify-center sm:border-0 sm:py-0">
                  <NavLink to="/patterns" end className={navLink}>
                    Library
                  </NavLink>
                  {online && (
                    <>
                      <NavLink to="/projects" className={navLink}>
                        Projects
                      </NavLink>
                      <NavLink to="/patterns/new" className={navLink}>
                        Add PDF
                      </NavLink>
                    </>
                  )}
                </div>
                <div className="col-start-2 row-start-1 flex min-w-0 items-center justify-end gap-2 sm:col-start-3">
                  <span className="hidden whitespace-nowrap text-sm text-muted xl:inline">
                    {online ? "Signed in as" : "Offline reader:"} {user.username}
                  </span>
                  {online && offlineLibrary.state !== "idle" && (
                    <span
                      role="status"
                      className="hidden max-w-44 text-xs text-muted lg:inline"
                      aria-live="polite"
                    >
                      {offlineLibrary.state === "syncing"
                        ? `Saving library offline · ${String(offlineLibrary.completed)}/${String(offlineLibrary.total)}`
                        : offlineLibrary.state === "ready"
                          ? "Offline library ready"
                          : `Offline library incomplete · ${String(offlineLibrary.completed)}/${String(offlineLibrary.total)}`}
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    className="!min-h-10 !px-3 text-sm transition-transform active:scale-[0.97]"
                    aria-busy={signOut.isPending}
                    disabled={signOut.isPending || !online}
                    onClick={() => {
                      const continueSignOut = () => {
                        signOut.mutate();
                      };
                      const guardedSignOut = signOutHandlerRef.current;
                      if (guardedSignOut) {
                        guardedSignOut(continueSignOut);
                        return;
                      }
                      continueSignOut();
                    }}
                  >
                    <span aria-live="polite">
                      {signOut.isPending
                        ? "Signing out…"
                        : online
                          ? "Sign out"
                          : "Reconnect to sign out"}
                    </span>
                  </Button>
                </div>
              </>
            )}
            {!online && (
              <div
                role="status"
                className="col-span-2 row-start-3 flex min-w-0 items-center gap-2 rounded-xl border border-amber-600/25 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-950 sm:col-span-3 sm:row-start-2"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-amber-600/15 text-amber-800"
                >
                  !
                </span>
                <span className="font-semibold">Offline mode</span>
                <span className="min-w-0 text-amber-900/80">
                  Saved PDFs are readable; editing resumes when connected.
                </span>
              </div>
            )}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-[100rem] px-4 py-4 sm:px-6 sm:py-6 xl:px-8">
          {signOut.isError && (
            <p role="alert" className="mb-4">
              {errorMessage(signOut.error)}
            </p>
          )}
          <Outlet />
        </main>
      </div>
    </SignOutGuardContext.Provider>
  );
}
