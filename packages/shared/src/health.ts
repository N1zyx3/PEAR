export type ComponentStatus = "up" | "down";

export interface ComponentHealth {
  status: ComponentStatus;
  latencyMs: number;
  error?: string;
}

export type HealthCheckName = "database" | "redis" | "storage";

export interface HealthReport {
  status: "ok" | "degraded";
  checks: Record<HealthCheckName, ComponentHealth>;
  version: string;
  uptimeSeconds: number;
  timestamp: string;
}
