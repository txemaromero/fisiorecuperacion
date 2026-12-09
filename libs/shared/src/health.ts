/** Resposta de `GET /health`. */
export interface HealthResponse {
  status: 'ok' | 'error';
  service: string;
  version: string;
  uptimeSeconds: number;
  timestamp: string;
}
