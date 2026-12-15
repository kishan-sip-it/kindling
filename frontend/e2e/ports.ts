// E2E server ports. Dev and E2E servers may only use 5299-5310 (5299 = dev,
// 5300 = preview). Override with E2E_API_PORT / E2E_WEB_PORT when one is busy.
export const PORT_MIN = 5299;
export const PORT_MAX = 5310;

export function e2ePort(raw: string | undefined, fallback: number): number {
  const port = raw === undefined || raw === "" ? fallback : Number(raw);
  if (!Number.isInteger(port) || port < PORT_MIN || port > PORT_MAX) {
    throw new Error(`E2E port ${raw} must be an integer in ${PORT_MIN}-${PORT_MAX}`);
  }
  return port;
}

export const API_PORT = e2ePort(process.env.E2E_API_PORT, 5308);
export const WEB_PORT = e2ePort(process.env.E2E_WEB_PORT, 5307);
