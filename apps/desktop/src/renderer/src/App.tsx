import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { DailySummaryPage } from "./pages/DailySummaryPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EscalationCenterPage } from "./pages/EscalationCenterPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SummaryHistoryPage } from "./pages/SummaryHistoryPage";

const navItems = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/daily-summary", label: "Daily Summary" },
  { to: "/escalations", label: "Escalation Center" },
  { to: "/history", label: "Summary History" },
  { to: "/settings", label: "Settings" }
];

function Sidebar(): JSX.Element {
  const location = useLocation();
  return (
    <aside className="w-72 border-r border-slate-200 bg-panel p-4 dark:border-slate-800">
      <h1 className="mb-6 text-xl font-semibold tracking-tight">STR Ops Desktop</h1>
      <nav className="space-y-2">
        {navItems.map((item) => {
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={[
                "block rounded-md px-3 py-2 text-sm transition",
                active ? "bg-accent/20 text-accent" : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              ].join(" ")}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

export function App(): JSX.Element {
  return (
    <div className="flex min-h-screen bg-bg text-text">
      <Sidebar />
      <main className="flex-1 p-6">
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/daily-summary" element={<DailySummaryPage />} />
          <Route path="/escalations" element={<EscalationCenterPage />} />
          <Route path="/history" element={<SummaryHistoryPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </main>
    </div>
  );
}
