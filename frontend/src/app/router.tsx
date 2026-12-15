// Every route of spec §8. Settings, Reports and Import are code-split (spec §8).
import { lazy, Suspense, type ReactNode } from "react";
import { Outlet, ScrollRestoration, createBrowserRouter, type RouteObject } from "react-router-dom";
import { AppToaster } from "./AppToaster";
import { RequireAdmin, RequireAuth, RequirePasswordChanged } from "./guards";
import { ErrorPage } from "./pages/ErrorPage";
import { NotFound } from "./pages/NotFound";
import { ChangePassword } from "../features/auth/ChangePassword";
import { Login } from "../features/auth/Login";
import { HostedForm } from "../features/public/HostedForm";
import { Landing } from "../features/public/Landing";
import { BoardPage } from "../features/board/BoardPage";
import { LeadPage } from "../features/lead/LeadPage";
import { LeadsPage } from "../features/leads/LeadsPage";
import { TodayPage } from "../features/today/TodayPage";
import { TasksPage } from "../features/tasks/TasksPage";
import { TeamPage } from "../features/team/TeamPage";
import { SettingsLayout } from "../features/settings/SettingsLayout";
import { Skeleton } from "../ui/Skeleton";
import { AppShell } from "./shell/AppShell";

function RootLayout() {
  return (
    <>
      <Outlet />
      <AppToaster />
      <ScrollRestoration />
    </>
  );
}


const MyAccount = lazy(() => import("../features/settings/MyAccount").then((m) => ({ default: m.MyAccount })));
const WorkspaceSettings = lazy(() => import("../features/settings/WorkspaceSettings").then((m) => ({ default: m.WorkspaceSettings })));
const FormSettings = lazy(() => import("../features/settings/FormSettings").then((m) => ({ default: m.FormSettings })));
const TagSettings = lazy(() => import("../features/settings/TagSettings").then((m) => ({ default: m.TagSettings })));
const LostReasons = lazy(() => import("../features/settings/LostReasons").then((m) => ({ default: m.LostReasons })));

const ReportsPage = lazy(() => import("../features/reports/ReportsPage").then((m) => ({ default: m.ReportsPage })));
const ImportPage = lazy(() => import("../features/import/ImportPage").then((m) => ({ default: m.ImportPage })));

const lazyPage = (node: ReactNode) => <Suspense fallback={<Skeleton lines={6} />}>{node}</Suspense>;

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <ErrorPage standalone />,
    children: [
      // Public
      { path: "/", element: <Landing /> },
      { path: "/login", element: <Login /> },
      { path: "/f/:formKey", element: <HostedForm /> },
      // The reserved key "main" resolves to the main workspace (spec §4.2 Public).
      { path: "/contact", element: <HostedForm formKey="main" /> },
      {
        element: <RequireAuth />,
        children: [
          { path: "/change-password", element: <ChangePassword /> },
          {
            element: <RequirePasswordChanged />,
            children: [
              {
                element: <AppShell />,
                children: [
                  {
                    // Errors inside a screen keep the rail and tab bar.
                    errorElement: <ErrorPage />,
                    children: [
                      { path: "/today", element: <TodayPage /> },
                      { path: "/leads", element: <LeadsPage /> },
                      { path: "/leads/new", element: <LeadsPage newLead /> },
                      { path: "/leads/:id", element: <LeadPage /> },
                      { path: "/board", element: <BoardPage /> },
                      { path: "/tasks", element: <TasksPage /> },
                      { path: "/reports", element: lazyPage(<ReportsPage />) },
                      {
                        element: <SettingsLayout />,
                        children: [
                          { path: "/settings", element: null },
                          { path: "/settings/tags", element: lazyPage(<TagSettings />) },
                          { path: "/settings/account", element: lazyPage(<MyAccount />) },
                          {
                            element: <RequireAdmin />,
                            children: [
                              { path: "/settings/workspace", element: lazyPage(<WorkspaceSettings />) },
                              { path: "/settings/form", element: lazyPage(<FormSettings />) },
                              { path: "/settings/lost-reasons", element: lazyPage(<LostReasons />) },
                            ],
                          },
                        ],
                      },
                      {
                        element: <RequireAdmin />,
                        children: [
                          { path: "/leads/import", element: lazyPage(<ImportPage />) },
                          { path: "/team", element: <TeamPage /> },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      { path: "*", element: <NotFound standalone /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes, {
    future: {
      v7_relativeSplatPath: true,
      v7_fetcherPersist: true,
      v7_normalizeFormMethod: true,
      v7_partialHydration: true,
      v7_skipActionErrorRevalidation: true,
    },
  });
}
