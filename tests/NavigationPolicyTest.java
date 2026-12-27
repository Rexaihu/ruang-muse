package id.ruangmuse.hub;

public final class NavigationPolicyTest {
    private static void expect(Object expected, Object actual, String label) {
        if (expected == null ? actual != null : !expected.equals(actual)) {
            throw new AssertionError(label + ": expected " + expected + ", got " + actual);
        }
    }

    public static void main(String[] args) {
        // Main-frame trusted Muse origins and about:blank pass.
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(true, "https", "muse.ai", "muse.ai", null),
            "main-frame muse.ai");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(true, "https", "www.muse.ai", "www.muse.ai", null),
            "main-frame www.muse.ai");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(true, "about", null, null, null, "blank"),
            "main-frame about:blank");

        // Main-frame external HTTPS origins are blocked for dialog/record.
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "external.example", "external.example", null),
            "main-frame external https");
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "sub.muse.ai", "sub.muse.ai", null),
            "main-frame subdomain");
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "muse.ai.evil.example", "muse.ai.evil.example", null),
            "main-frame suffix spoof");
        expect(NavigationPolicy.Decision.BLOCK_EXTERNAL,
            NavigationPolicy.decide(true, "https", "muse.ai:8443", "muse.ai", null),
            "main-frame non-default port");

        // Main-frame http, userinfo, and non-https schemes are hard-blocked.
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "http", "external.example", "external.example", null),
            "main-frame http external");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "http", "muse.ai", "muse.ai", null),
            "main-frame http muse.ai");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "https", "user@muse.ai", "muse.ai", "user"),
            "main-frame userinfo muse.ai");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "https", "muse.ai@evil.example", "evil.example", "muse.ai"),
            "main-frame userinfo spoof");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "javascript", null, null, null),
            "main-frame javascript scheme");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "file", "", "", null),
            "main-frame file scheme");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "data", null, null, null),
            "main-frame data scheme");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "data", null, null, null, "text/html,<h1>x</h1>"),
            "main-frame data html");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "blob", null, null, null, "https://muse.ai/550e8400-e29b-41d4-a716-446655440000"),
            "main-frame blob scheme");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "about", null, null, null, "srcdoc"),
            "main-frame about:srcdoc");
        expect(NavigationPolicy.Decision.BLOCK_INSECURE,
            NavigationPolicy.decide(true, "about", "blank", "blank", null, "//blank"),
            "main-frame about://blank");

        // Subresources (images, scripts, CSS, fetch/XHR) over HTTPS pass.
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "https", "cdn.muse.ai", "cdn.muse.ai", null),
            "subresource cdn https");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "https", "api.muse.ai", "api.muse.ai", null),
            "subresource api https");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "https", "fonts.gstatic.com", "fonts.gstatic.com", null),
            "subresource external https");

        // External HTTPS subframes (auth/captcha) pass without dialog.
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "https", "accounts.google.com", "accounts.google.com", null),
            "subframe external https auth");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "https", "challenges.cloudflare.com", "challenges.cloudflare.com", null),
            "subframe external https captcha");

        // Subresources and subframes with data:, blob:, and about:blank pass.
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "data", null, null, null),
            "subresource data scheme");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "data", null, null, null, "image/png;base64,iVBORw0KGgo="),
            "subresource data inline image");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "blob", null, null, null, "https://muse.ai/550e8400-e29b-41d4-a716-446655440000"),
            "subresource blob");
        expect(NavigationPolicy.Decision.ALLOW,
            NavigationPolicy.decide(false, "about", null, null, null, "blank"),
            "subframe about:blank");

        // Subframes with other non-https schemes or userinfo are silently blocked.
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "http", "evil.example", "evil.example", null),
            "subframe http external");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "http", "muse.ai", "muse.ai", null),
            "subframe http muse.ai");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "https", "user@evil.example", "evil.example", "user"),
            "subframe userinfo");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "file", "", "", null),
            "subframe file scheme");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "javascript", null, null, null),
            "subframe javascript scheme");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "intent", "scan", "scan", null, "//scan"),
            "subframe intent scheme");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "about", null, null, null, "srcdoc"),
            "subframe about:srcdoc");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "about", "blank", "blank", null, "//blank"),
            "subframe about://blank");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "about", null, null, null),
            "subframe about without blank");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "data", "user@evil.example", "evil.example", "user", "//user@evil.example/x"),
            "subframe data userinfo");
        expect(NavigationPolicy.Decision.BLOCK_SILENT,
            NavigationPolicy.decide(false, "blob", "user@evil.example", "evil.example", "user", "//user@evil.example/x"),
            "subframe blob userinfo");

        // Canonical URL and one-time GET approval matching.
        String approved = NavigationPolicy.canonicalUrl("https", "Example.COM", "", null);
        String normalized = NavigationPolicy.canonicalUrl("https", "example.com", "/", null);
        expect("https://example.com/", approved, "canonical empty path");
        expect(true,
            NavigationPolicy.isApprovedMatch(approved, normalized, "GET", false),
            "approved GET matches normalized path");
        expect(false,
            NavigationPolicy.isApprovedMatch(approved, normalized, "POST", false),
            "POST never matches GET approval");
        expect(false,
            NavigationPolicy.isApprovedMatch(approved, normalized, "GET", true),
            "expired approval rejected");
        expect(false,
            NavigationPolicy.isApprovedMatch(
                approved,
                NavigationPolicy.canonicalUrl("https", "example.com", "/other", null),
                "GET",
                false),
            "different path rejected");

        // Host label never leaks userinfo.
        expect("external.example",
            NavigationPolicy.hostLabel("https", "External.Example", -1, null),
            "standard https host label");
        expect("muse.ai:8443",
            NavigationPolicy.hostLabel("https", "muse.ai", 8443, null),
            "non-default port host label");
        expect("https://evil.example",
            NavigationPolicy.hostLabel("https", "evil.example", -1, "secret:pass"),
            "userinfo omitted from host label");
        expect("http://evil.example",
            NavigationPolicy.hostLabel("http", "evil.example", -1, null),
            "http scheme shown in host label");

        System.out.println("PASS: NavigationPolicy intercept, subframe, canonical URL, and approval cases");
    }
}
