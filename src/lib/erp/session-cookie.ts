// Its own module so the proxy can read the name without loading Prisma: a
// database client failing to start in the proxy takes every page down.
export const SESSION_COOKIE = "erp_session";
