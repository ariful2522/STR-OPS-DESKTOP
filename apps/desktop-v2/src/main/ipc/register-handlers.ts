import { registerDashboardHandlers } from "./handlers/dashboard.handlers";
import { registerReportHandlers } from "./handlers/reports.handlers";
import { registerEscalationHandlers } from "./handlers/escalations.handlers";
import { registerSettingsHandlers } from "./handlers/settings.handlers";

export function registerIpcHandlers(): void {
  registerDashboardHandlers();
  registerReportHandlers();
  registerEscalationHandlers();
  registerSettingsHandlers();
}
