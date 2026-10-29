import { Navigate, type RouteObject } from "react-router";

import { PublicOnly, RequireAuth } from "./components/AuthGuards";
import { Layout } from "./components/Layout";
import { LibraryPage } from "./pages/LibraryPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProjectFolderPage } from "./pages/ProjectFolderPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { RecentlyDeletedPage } from "./pages/RecentlyDeletedPage";
import { SignInPage } from "./pages/SignInPage";
import { SignUpPage } from "./pages/SignUpPage";
import { UploadPage } from "./pages/UploadPage";

/** Route table, shared by the real router (main.tsx) and tests (memory router). */
export const routes: RouteObject[] = [
  {
    element: <Layout />,
    // Shown only while a lazily loaded page (the pattern viewer) arrives on first visit.
    hydrateFallbackElement: (
      <p role="status" className="p-8 text-muted">
        Loading Tailor’s Tack…
      </p>
    ),
    children: [
      { index: true, element: <Navigate to="/patterns" replace /> },
      {
        element: <PublicOnly />,
        children: [
          { path: "sign-in", element: <SignInPage /> },
          { path: "sign-up", element: <SignUpPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          { path: "patterns", element: <LibraryPage /> },
          { path: "patterns/new", element: <UploadPage /> },
          { path: "patterns/deleted", element: <RecentlyDeletedPage /> },
          { path: "projects", element: <ProjectsPage /> },
          // The old All patterns page; My patterns does that job now.
          { path: "projects/all", element: <Navigate to="/patterns" replace /> },
          { path: "projects/:projectId", element: <ProjectFolderPage /> },
          {
            path: "patterns/:patternId",
            // Loaded on first use: PDF.js is most of the app's size, and the sign-in
            // and library pages should not wait for it.
            lazy: async () => ({ Component: (await import("./pages/PatternPage")).PatternPage }),
          },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];
