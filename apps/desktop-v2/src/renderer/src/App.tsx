import { NavLink, Route, Routes } from "react-router-dom";
import DashboardPage from "./pages/DashboardPage";
import ReportsPage from "./pages/ReportsPage";
import EscalationCenterPage from "./pages/EscalationCenterPage";
import SettingsPage from "./pages/SettingsPage";
import { deploymentMode } from "./lib/ops-api";

type NavItem = {
  to: string;
  label: string;
  icon: string;
  end?: boolean;
};

const navItems: NavItem[] = [
  { to: "/", label: "Dashboard", icon: "DS", end: true },
  { to: "/reports", label: "Reports", icon: "RP" },
  { to: "/escalations", label: "Escalations", icon: "ES" },
  { to: "/settings", label: "Settings", icon: "ST" }
];

export default function App() {
  const mode = deploymentMode();

  return (
    <div className="shell">
      <aside className="sidebar">
        <div>
          <div className="eyebrow">STR Operations</div>
          <h1 className="display-title mt-3 text-3xl font-semibold">
            Control room for guest ops, revenue, and reporting.
          </h1>
          <p className="muted mt-4 text-sm leading-6">
            Version 2 combines pipeline execution, reporting, escalations, and response performance in one desktop workflow.
          </p>
        </div>

        <nav className="mt-10 flex flex-1 flex-col gap-2">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-white/5 text-xs font-bold tracking-[0.2em] text-white/80">
                {item.icon}
              </span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="panel p-4 text-sm leading-6">
          <div className="eyebrow">Release Focus</div>
          <p className="mt-3 text-white">Daily, weekly, and monthly reporting with revenue and response-rate visibility.</p>
          <p className="muted mt-2">Email delivery, imports, exports, and timezone controls are intentionally deferred to v3.</p>
          {mode !== "desktop" ? (
            <p className="mt-3 rounded-2xl bg-white/5 px-3 py-2 text-[13px] text-white/85">
              {mode === "web-api"
                ? "Web API mode is active. Integrations run through a backend service instead of browser-local stubs."
                : "Web mode uses seeded browser-local data. Add a backend service before exposing live Hostaway or OpenAI integrations on the web."}
            </p>
          ) : null}
        </div>
      </aside>

      <main className="page">
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/escalations" element={<EscalationCenterPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}
