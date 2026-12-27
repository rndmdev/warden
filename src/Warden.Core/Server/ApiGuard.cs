using System.Security.Cryptography;
using System.Text;

namespace Warden.Core.Server;

public enum ApiGuardOutcome
{
    Allow,
    ForbiddenHost,
    ForbiddenOrigin,
    Unauthorized,
    UnsupportedMediaType,
}

/// <summary>
/// Case-insensitive HTTP security guard for Warden's local panel API:
/// enforces localhost Host &amp; Origin, constant-time session token, and JSON Content-Type for mutating calls.
/// </summary>
public static class ApiGuard
{
    private static bool IsLocalHost(string? host) =>
        host != null && (host.Equals("localhost", StringComparison.OrdinalIgnoreCase) || host.Equals("127.0.0.1", StringComparison.OrdinalIgnoreCase));

    public static ApiGuardOutcome Check(
        string? host,
        string? origin,
        string? path,
        string? method,
        string? contentType,
        string? providedToken,
        string expectedToken)
    {
        if (!IsLocalHost(host)) return ApiGuardOutcome.ForbiddenHost;

        if (!string.IsNullOrWhiteSpace(origin))
        {
            if (!Uri.TryCreate(origin.Trim(), UriKind.Absolute, out var oUri) || !IsLocalHost(oUri.Host))
                return ApiGuardOutcome.ForbiddenOrigin;
        }

        var p = path ?? "/";
        var isApi = p.StartsWith("/api/", StringComparison.OrdinalIgnoreCase) || p.Equals("/api", StringComparison.OrdinalIgnoreCase);
        var isPing = p.Equals("/api/ping", StringComparison.OrdinalIgnoreCase);
        var isBridge = p.StartsWith("/api/bridge/", StringComparison.OrdinalIgnoreCase);

        if (isApi && !isPing && !isBridge)
        {
            var tokOk = CryptographicOperations.FixedTimeEquals(
                Encoding.UTF8.GetBytes(providedToken ?? ""),
                Encoding.UTF8.GetBytes(expectedToken ?? ""));
            if (!tokOk) return ApiGuardOutcome.Unauthorized;

            var m = method ?? "GET";
            if (m.Equals("POST", StringComparison.OrdinalIgnoreCase)
                || m.Equals("PUT", StringComparison.OrdinalIgnoreCase)
                || m.Equals("PATCH", StringComparison.OrdinalIgnoreCase)
                || m.Equals("DELETE", StringComparison.OrdinalIgnoreCase))
            {
                var media = (contentType ?? "").Split(';', 2)[0].Trim();
                if (!media.Equals("application/json", StringComparison.OrdinalIgnoreCase))
                    return ApiGuardOutcome.UnsupportedMediaType;
            }
        }

        return ApiGuardOutcome.Allow;
    }
}
