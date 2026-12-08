export interface HealthStatusResponse {
  status: 'healthy' | 'degraded';
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  database: {
    status: 'connected' | 'disconnected';
    latencyMs: number;
    error?: string;
  };
}
