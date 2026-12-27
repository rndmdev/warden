using Warden.Core.Server;
using Xunit;

namespace Warden.Tests;

public class ApiGuardTests
{
    private const string Tok = "secret-token-123";

    [Theory]
    [InlineData("/api/players")]
    [InlineData("/API/players")]
    [InlineData("/Api/Players/Action")]
    [InlineData("/API/status")]
    public void MissingToken_CaseInsensitiveApi_ReturnsUnauthorized(string path)
    {
        var r = ApiGuard.Check("localhost", null, path, "GET", null, "", Tok);
        Assert.Equal(ApiGuardOutcome.Unauthorized, r);
    }

    [Theory]
    [InlineData("https://evil.example")]
    [InlineData("http://attacker.local:8080")]
    [InlineData("not-a-url")]
    public void ForeignOrigin_ReturnsForbidden(string origin)
    {
        var r = ApiGuard.Check("127.0.0.1", origin, "/api/players/action", "POST", "application/json", Tok, Tok);
        Assert.Equal(ApiGuardOutcome.ForbiddenOrigin, r);
    }

    [Fact]
    public void MutatingApi_WithoutJsonContentType_ReturnsUnsupportedMediaType()
    {
        var r1 = ApiGuard.Check("localhost", "http://localhost:8070", "/API/players/action", "POST", "text/plain", Tok, Tok);
        Assert.Equal(ApiGuardOutcome.UnsupportedMediaType, r1);

        var r2 = ApiGuard.Check("localhost", "http://localhost:8070", "/api/players/action", "POST", null, Tok, Tok);
        Assert.Equal(ApiGuardOutcome.UnsupportedMediaType, r2);

        var ok = ApiGuard.Check("localhost", "http://localhost:8070", "/api/players/action", "POST", "application/json; charset=utf-8", Tok, Tok);
        Assert.Equal(ApiGuardOutcome.Allow, ok);
    }

    [Fact]
    public void HostCheck_Ping_AndBridgeRoutes_BehaveProperly()
    {
        Assert.Equal(ApiGuardOutcome.ForbiddenHost, ApiGuard.Check("evil.com", null, "/api/ping", "GET", null, null, Tok));
        Assert.Equal(ApiGuardOutcome.Allow, ApiGuard.Check("127.0.0.1", null, "/API/ping", "GET", null, null, Tok));
        Assert.Equal(ApiGuardOutcome.Allow, ApiGuard.Check("127.0.0.1", null, "/API/bridge/heartbeat", "POST", "application/json", null, Tok));
    }
}
