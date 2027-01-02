import {
  buildForbiddenResponse,
  evaluateSameOriginGuard,
  isAllowedOrigin,
} from "../../_shared/apiGuard";
import { NO_STORE_CACHE_HEADERS } from "../../_shared/cacheHeaders";
import {
  buildProxyCorsHeaders,
  handleVodProxyRequest,
  isBlockedSegmentPath,
  validateProxyTargetUrl,
} from "../../_shared/vodProxy";
import {
  canFallbackToVodProxySignature,
  getVodProxySigningSecret,
  verifyVodProxySignatureDetailed,
} from "../../_shared/vodProxySign";

const MANIFEST_ONLY_ENFORCED = true;

async function authorizeVodProxy(
  context: EventContext<any, any, any>
): Promise<
  | { ok: true; reqUrl: URL; allowedCorsOrigin: string; signingSecret: string }
  | { ok: false; response: Response }
> {
  const reqUrl = new URL(context.request.url);
  const env = context.env as Record<string, any>;
  const signingSecret = getVodProxySigningSecret(env);
  const preAuth = (context.data as Record<string, any> | undefined)
    ?.vodProxyAuth as { allowedCorsOrigin?: string; verified?: boolean } | undefined;

  let allowedCorsOrigin = preAuth?.allowedCorsOrigin || reqUrl.origin;
  if (!preAuth?.verified) {
    const fetchDest = (context.request.headers.get("Sec-Fetch-Dest") || "").toLowerCase();
    const fetchMode = (context.request.headers.get("Sec-Fetch-Mode") || "").toLowerCase();
    const guard = evaluateSameOriginGuard(context.request, reqUrl, true, env);
    if (!guard.allowed) {
      if (
        !canFallbackToVodProxySignature(context.request, reqUrl, (candidate, url) =>
          isAllowedOrigin(candidate, url, env)
        )
      ) {
        return {
          ok: false,
          response: buildForbiddenResponse(reqUrl, "origin-forbidden"),
        };
      }
      allowedCorsOrigin = reqUrl.origin;
    } else {
      allowedCorsOrigin = guard.corsOrigin;
    }

    if (fetchDest === "document" || fetchMode === "navigate") {
      const navErr = buildForbiddenResponse(
        reqUrl,
        "document-navigation-forbidden",
        allowedCorsOrigin
      );
      navErr.headers.set("X-Content-Type-Options", "nosniff");
      navErr.headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
      return { ok: false, response: navErr };
    }

    if (signingSecret) {
      const sigCheck = await verifyVodProxySignatureDetailed(
        reqUrl,
        signingSecret,
        MANIFEST_ONLY_ENFORCED
      );
      if (!sigCheck.ok) {
        return {
          ok: false,
          response: buildForbiddenResponse(
            reqUrl,
            sigCheck.reason || "sig-invalid",
            allowedCorsOrigin
          ),
        };
      }
    } else if (!guard.allowed) {
      return {
        ok: false,
        response: buildForbiddenResponse(
          reqUrl,
          "origin-forbidden",
          allowedCorsOrigin
        ),
      };
    }
  }

  return { ok: true, reqUrl, allowedCorsOrigin, signingSecret };
}

export const onRequestGet: PagesFunction = async (context) => {
  const auth = await authorizeVodProxy(context);
  if (auth.ok === false) return auth.response;

  return handleVodProxyRequest({
    targetUrl: auth.reqUrl.searchParams.get("url") || "",
    reqOrigin: auth.reqUrl.origin,
    allowedCorsOrigin: auth.allowedCorsOrigin,
    rangeHeader: context.request.headers.get("Range"),
    mode: "manifest",
    manifestOnlyEnforced: MANIFEST_ONLY_ENFORCED,
    signingSecret: auth.signingSecret,
  });
};

export const onRequestHead: PagesFunction = async (context) => {
  const auth = await authorizeVodProxy(context);
  if (auth.ok === false) return auth.response;

  const targetUrl = auth.reqUrl.searchParams.get("url") || "";
  const corsHeaders = {
    ...buildProxyCorsHeaders(auth.allowedCorsOrigin),
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
  const validation = validateProxyTargetUrl(targetUrl);
  if ("reason" in validation) {
    return new Response(null, {
      status: 400,
      headers: {
        ...corsHeaders,
        ...NO_STORE_CACHE_HEADERS,
      },
    });
  }
  const pathLower = validation.url.pathname.toLowerCase();
  if (MANIFEST_ONLY_ENFORCED && isBlockedSegmentPath(pathLower)) {
    return new Response(null, {
      status: 403,
      headers: {
        ...corsHeaders,
        ...NO_STORE_CACHE_HEADERS,
        "X-Proxy-Reason": "segment-disabled",
      },
    });
  }
  const isKey = pathLower.endsWith(".key");
  return new Response(null, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type": isKey
        ? "application/octet-stream"
        : "application/vnd.apple.mpegurl; charset=utf-8",
      "Accept-Ranges": "none",
      "Cache-Control": isKey ? "public, max-age=3600" : "public, max-age=10",
    },
  });
};
