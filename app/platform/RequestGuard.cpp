#include "app/platform/RequestGuard.h"

#include <array>
#include <cstddef>
#include <random>

namespace gitara::platform {
namespace {

constexpr std::array<std::string_view, 10> kStateChangingPaths = {
    "/api/save_settings",
    "/api/library/save",
    "/api/library/delete",
    "/api/heartbeat",
    "/api/closing",
    "/api/ai/config/save",
    "/api/ai/models",
    "/api/ai/chat",
    "/api/ai/test",
    "/api/clipboard/copy_audio"
};

char toLowerAscii(char c) noexcept {
    return (c >= 'A' && c <= 'Z') ? static_cast<char>(c - 'A' + 'a') : c;
}

bool iequals(std::string_view a, std::string_view b) noexcept {
    if (a.size() != b.size()) return false;
    for (std::size_t i = 0; i < a.size(); ++i) {
        if (toLowerAscii(a[i]) != toLowerAscii(b[i])) return false;
    }
    return true;
}

std::string_view trimBlanks(std::string_view s) noexcept {
    while (!s.empty() && (s.front() == ' ' || s.front() == '\t')) s.remove_prefix(1);
    while (!s.empty() && (s.back() == ' ' || s.back() == '\t')) s.remove_suffix(1);
    return s;
}

bool isLocalAuthority(std::string_view authority, int port, bool portRequired) {
    const std::size_t colon = authority.find(':');
    const std::string_view name = authority.substr(0, colon);
    if (!iequals(name, "127.0.0.1") && !iequals(name, "localhost")) return false;
    if (colon == std::string_view::npos) return !portRequired;
    return authority.substr(colon + 1) == std::to_string(port);
}

bool isOwnOrigin(std::string_view origin, int port) {
    constexpr std::string_view kScheme = "http://";
    if (!iequals(origin.substr(0, kScheme.size()), kScheme)) return false;
    return isLocalAuthority(origin.substr(kScheme.size()), port, true);
}

} // namespace

std::string_view findHeaderValue(std::string_view headerBlock, std::string_view name) noexcept {
    std::size_t lineEnd = headerBlock.find("\r\n"); // pomija linię żądania
    while (lineEnd != std::string_view::npos) {
        const std::size_t lineStart = lineEnd + 2;
        lineEnd = headerBlock.find("\r\n", lineStart);
        const std::string_view line = (lineEnd == std::string_view::npos)
            ? headerBlock.substr(lineStart)
            : headerBlock.substr(lineStart, lineEnd - lineStart);
        const std::size_t colon = line.find(':');
        if (colon != std::string_view::npos && iequals(line.substr(0, colon), name)) {
            return trimBlanks(line.substr(colon + 1));
        }
    }
    return {};
}

bool isStateChangingApiPath(std::string_view path) noexcept {
    for (std::string_view p : kStateChangingPaths) {
        if (p == path) return true;
    }
    return false;
}

RequestVerdict evaluateRequest(const RequestInfo& req, int port, std::string_view sessionToken) {
    // Host spoza localhost oznacza obcą domenę wskazującą na 127.0.0.1 (DNS rebinding).
    if (!isLocalAuthority(req.host, port, false)) return RequestVerdict::Forbidden;
    if (!req.origin.empty() && !isOwnOrigin(req.origin, port)) return RequestVerdict::Forbidden;

    if (req.method != "GET" && req.method != "POST") return RequestVerdict::MethodNotAllowed;

    if (req.path.substr(0, 5) == "/api/") {
        // Proste żądania GET z obcych stron nie mają nagłówka Origin, ale mają Sec-Fetch-Site.
        // "same-site" też odrzucamy: to inny port na localhost.
        if (!req.secFetchSite.empty() && req.secFetchSite != "same-origin" && req.secFetchSite != "none") {
            return RequestVerdict::Forbidden;
        }
    }

    if (isStateChangingApiPath(req.path)) {
        if (req.method != "POST") return RequestVerdict::MethodNotAllowed;
        if (sessionToken.empty() || req.token != sessionToken) return RequestVerdict::Forbidden;
    }
    return RequestVerdict::Allow;
}

std::string generateSessionToken() {
    static constexpr char kHex[] = "0123456789abcdef";
    std::random_device rd;
    std::string out;
    out.reserve(32);
    for (int word = 0; word < 4; ++word) {
        unsigned int value = rd();
        for (int i = 0; i < 8; ++i) {
            out.push_back(kHex[value & 0x0fu]);
            value >>= 4;
        }
    }
    return out;
}

} // namespace gitara::platform
