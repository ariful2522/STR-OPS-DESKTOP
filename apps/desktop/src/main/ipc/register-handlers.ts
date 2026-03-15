import { registerDashboardHandlers } from "./handlers/dashboard.handlers";
import { registerEscalationHandlers } from "./handlers/escalations.handlers";
import { registerSettingsHandlers } from "./handlers/settings.handlers";
import { registerSummaryHandlers } from "./handlers/summary.handlers";

export function registerIpcHandlers(): void {
  registerDashboardHandlers();
  registerEscalationHandlers();
  registerSettingsHandlers();
  registerSummaryHandlers();
}
