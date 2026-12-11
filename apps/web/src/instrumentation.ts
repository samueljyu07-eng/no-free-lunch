import type { Instrumentation } from "next";

/** Uncaught server errors (pages, route handlers, server actions) go to the same reporter as handled ones. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const { reportError } = await import("@/lib/report");
  const digest = typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined;
  await reportError(`request.${context.routeType}`, err, {
    method: request.method,
    // Path only: query strings can carry ids we don't want in alerts.
    path: request.path.split("?")[0],
    route: context.routePath,
    digest,
  });
};
