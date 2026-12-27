package id.ruangmuse.hub;

import java.util.Locale;

/**
 * Pure navigation and intercept decision logic for SessionClient.
 *
 * Explicit main-frame and subframe/subresource policy:
 * - Main-frame navigations are allowed for trusted HTTPS origins (exact
 *   authority "muse.ai" or "www.muse.ai", no userinfo) and for about:blank
 *   (no network load; bridge injection remains gated off because trusted()
 *   is false). Other valid HTTPS destinations are blocked and routed to the
 *   external-navigation dialog/record flow; data:, blob:, other non-HTTPS
 *   schemes, missing-host, or userinfo destinations are hard-blocked
 *   without a 'Buka' option.
 * - Non-main-frame requests (subframe/iframe navigations and page
 *   subresources such as images, scripts, CSS, fetch/XHR) are allowed for
 *   HTTPS without userinfo and for data:, blob:, and about:blank so inline
 *   assets, previews, blank iframes, auth/captcha iframes, and Muse assets
 *   work normally. Other non-HTTPS schemes (http, file, javascript, intent,
 *   other about:*, etc.) and userinfo requests are silently blocked without
 *   dialogs to avoid spam.
 */
final class NavigationPolicy {
    enum Decision {
        ALLOW,
        BLOCK_EXTERNAL,
        BLOCK_INSECURE,
        BLOCK_SILENT
    }

    private NavigationPolicy() {}

    private static boolean hasUserInfo(String authority, String userInfo) {
        return userInfo != null || (authority != null && authority.contains("@"));
    }

    static boolean isTrustedOrigin(String scheme, String authority, String userInfo) {
        return "https".equals(scheme)
            && userInfo == null
            && ("muse.ai".equals(authority) || "www.muse.ai".equals(authority));
    }

    static boolean isSafeHttps(String scheme, String authority, String host, String userInfo) {
        return "https".equals(scheme)
            && authority != null
            && !authority.isEmpty()
            && !hasUserInfo(authority, userInfo)
            && host != null
            && !host.trim().isEmpty();
    }

    static boolean isAboutBlank(String scheme, String schemeSpecificPart,
                                String authority, String host, String userInfo) {
        return "about".equals(scheme)
            && "blank".equals(schemeSpecificPart)
            && authority == null
            && host == null
            && userInfo == null;
    }

    private static boolean isAllowedNonMainLocalScheme(String scheme, String authority,
                                                       String userInfo) {
        return !hasUserInfo(authority, userInfo)
            && ("data".equals(scheme) || "blob".equals(scheme));
    }

    static Decision decide(boolean isMainFrame, String scheme, String authority,
                           String host, String userInfo) {
        return decide(isMainFrame, scheme, authority, host, userInfo, null);
    }

    static Decision decide(boolean isMainFrame, String scheme, String authority,
                           String host, String userInfo, String schemeSpecificPart) {
        if (isAboutBlank(scheme, schemeSpecificPart, authority, host, userInfo)) {
            return Decision.ALLOW;
        }
        if (!isMainFrame && isAllowedNonMainLocalScheme(scheme, authority, userInfo)) {
            return Decision.ALLOW;
        }
        if (!isSafeHttps(scheme, authority, host, userInfo)) {
            return isMainFrame ? Decision.BLOCK_INSECURE : Decision.BLOCK_SILENT;
        }
        if (!isMainFrame) {
            return Decision.ALLOW;
        }
        return isTrustedOrigin(scheme, authority, userInfo)
            ? Decision.ALLOW
            : Decision.BLOCK_EXTERNAL;
    }

    static String canonicalUrl(String scheme, String authority,
                               String encodedPath, String encodedQuery) {
        if (scheme == null || authority == null || authority.isEmpty()) return null;
        String path = (encodedPath == null || encodedPath.isEmpty()) ? "/" : encodedPath;
        String base = scheme.toLowerCase(Locale.ROOT) + "://"
            + authority.toLowerCase(Locale.ROOT) + path;
        return encodedQuery == null ? base : base + "?" + encodedQuery;
    }

    static boolean isApprovedMatch(String approvedCanonical, String candidateCanonical,
                                   String method, boolean expired) {
        return !expired
            && approvedCanonical != null
            && candidateCanonical != null
            && "GET".equalsIgnoreCase(method)
            && approvedCanonical.equals(candidateCanonical);
    }

    static String hostLabel(String scheme, String host, int port, String userInfo) {
        if (host != null && !host.trim().isEmpty()) {
            String lowerHost = host.toLowerCase(Locale.ROOT);
            if ("https".equals(scheme) && userInfo == null) {
                return port == -1 ? lowerHost : lowerHost + ":" + port;
            }
            return scheme != null && !scheme.isEmpty()
                ? scheme.toLowerCase(Locale.ROOT) + "://" + lowerHost
                : lowerHost;
        }
        return scheme != null && !scheme.isEmpty()
            ? scheme.toLowerCase(Locale.ROOT) + ":"
            : "tautan tidak valid";
    }
}
