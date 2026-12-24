import type { Context } from 'hono';
/** Request JSON, or an empty object. Handlers validate every field they read. */
export const body = (c: Context): Promise<any> => c.req.json<any>().catch(() => ({})).then((b) => (b && typeof b === 'object' ? b : {}));
