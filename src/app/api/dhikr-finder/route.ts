import type { IFinderLogEvent } from "@/definitions";
import {
  buildErrorResponse,
  runPreExecutionGuards,
} from "@/lib/dhikr-finder/guards";
import { runDhikrFinder } from "@/lib/dhikr-finder/pipeline";

export const runtime = "nodejs";
export const maxDuration = 15;

// ───── LOGGING HELPER ──────────────────────────────

function logRejectedRequest(httpStatus: number, startedAt: number): void {
  const event: IFinderLogEvent = {
    event: "dhikr_finder_request",
    httpStatus,
    totalMs: Math.max(0, Date.now() - startedAt),
  };
  console.info(JSON.stringify(event));
}

// ───── POST HANDLER ──────────────────────────────

export async function POST(request: Request): Promise<Response> {
  const startedAt = Date.now();
  try {
    const guardResult = await runPreExecutionGuards(request);
    if (!guardResult.ok) {
      logRejectedRequest(guardResult.response.status, startedAt);
      return guardResult.response;
    }

    const result = await runDhikrFinder(guardResult.data);
    if (!result.ok) {
      return buildErrorResponse("service_unavailable");
    }

    return new Response(JSON.stringify(result.response), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    logRejectedRequest(500, startedAt);
    return buildErrorResponse("internal_error");
  }
}

// ───── EXPLICIT 405 HANDLERS ──────────────────────────────

function methodNotAllowed(omitBody = false): Response {
  return buildErrorResponse("method_not_allowed", {
    extraHeaders: { Allow: "POST" },
    omitBody,
  });
}

export function GET(): Response {
  return methodNotAllowed();
}

export function PUT(): Response {
  return methodNotAllowed();
}

export function PATCH(): Response {
  return methodNotAllowed();
}

export function DELETE(): Response {
  return methodNotAllowed();
}

export function HEAD(): Response {
  return methodNotAllowed(true);
}

export function OPTIONS(): Response {
  return methodNotAllowed();
}
