#include "app/platform/AiHttpClient.h"

#include <algorithm>
#include <array>
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <sstream>
#include <vector>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <winhttp.h>
#else
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>
#endif

namespace gitara::platform {
namespace {

constexpr std::array<std::string_view, 4> kDefaultAllowedHosts = {
    "generativelanguage.googleapis.com",
    "api.deepseek.com",
    "api.openai.com",
    "openrouter.ai"
};

constexpr std::size_t kMaxAiResponseBytes = 4u * 1024u * 1024u;
constexpr std::size_t kMaxAiStderrBytes = 8192u;
constexpr int kMaxJsonNestingDepth = 64;

char toLowerAscii(char c) noexcept {
    return (c >= 'A' && c <= 'Z') ? static_cast<char>(c - 'A' + 'a') : c;
}

std::string toLowerCopy(std::string_view s) {
    std::string out;
    out.reserve(s.size());
    for (char c : s) out.push_back(toLowerAscii(c));
    return out;
}

bool endsWithAscii(std::string_view s, std::string_view suffix) {
    if (s.size() < suffix.size()) return false;
    return s.substr(s.size() - suffix.size()) == suffix;
}

bool parseIpv4Octets(std::string_view host, std::array<int, 4>& octets) {
    std::size_t pos = 0;
    for (int i = 0; i < 4; ++i) {
        if (pos >= host.size()) return false;
        std::size_t dot = (i < 3) ? host.find('.', pos) : host.size();
        if (dot == std::string_view::npos || dot == pos || dot - pos > 3) return false;
        int val = 0;
        for (std::size_t k = pos; k < dot; ++k) {
            if (!std::isdigit(static_cast<unsigned char>(host[k]))) return false;
            val = val * 10 + (host[k] - '0');
        }
        if (val < 0 || val > 255) return false;
        octets[static_cast<std::size_t>(i)] = val;
        pos = dot + 1;
    }
    return pos == host.size() + 1;
}

bool isBlockedHost(std::string_view hostLower) {
    if (hostLower.empty()) return true;
    if (hostLower == "localhost" || endsWithAscii(hostLower, ".localhost") ||
        endsWithAscii(hostLower, ".local") || hostLower == "0.0.0.0" ||
        hostLower == "::1" || hostLower == "[::1]") {
        return true;
    }
    if (hostLower.front() == '[' || hostLower.find(':') != std::string_view::npos) {
        // Blokuj wszystkie literaly IPv6 (np. [::1], [::ffff:127.0.0.1])
        return true;
    }
    std::array<int, 4> o{};
    if (parseIpv4Octets(hostLower, o)) {
        if (o[0] == 127 || o[0] == 10 || o[0] == 0) return true;
        if (o[0] == 192 && o[1] == 168) return true;
        if (o[0] == 169 && o[1] == 254) return true;
        if (o[0] == 172 && o[1] >= 16 && o[1] <= 31) return true;
    }
    return false;
}

std::string extractHostFromHttpsUrl(std::string_view url) {
    constexpr std::string_view kScheme = "https://";
    if (url.size() <= kScheme.size()) return {};
    if (toLowerCopy(url.substr(0, kScheme.size())) != kScheme) return {};
    const std::string_view rest = url.substr(kScheme.size());
    const std::size_t authEnd = rest.find_first_of("/?#");
    const std::string_view authority = (authEnd == std::string_view::npos) ? rest : rest.substr(0, authEnd);
    if (authority.empty() || authority.find('@') != std::string_view::npos) return {};
    if (authority.front() == '[') {
        const std::size_t rb = authority.find(']');
        if (rb == std::string_view::npos) return {};
        return toLowerCopy(authority.substr(0, rb + 1));
    }
    const std::size_t colon = authority.find(':');
    return toLowerCopy(authority.substr(0, colon));
}

bool isHexDigit(char c) noexcept {
    return (c >= '0' && c <= '9') ||
           (c >= 'a' && c <= 'f') ||
           (c >= 'A' && c <= 'F');
}

int hexValue(char c) noexcept {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
    if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
    return -1;
}

void appendUtf8Codepoint(std::string& out, unsigned int cp) {
    if (cp <= 0x7Fu) {
        out.push_back(static_cast<char>(cp));
    } else if (cp <= 0x7FFu) {
        out.push_back(static_cast<char>(0xC0u | (cp >> 6)));
        out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
    } else if (cp <= 0xFFFFu) {
        out.push_back(static_cast<char>(0xE0u | (cp >> 12)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3Fu)));
        out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
    } else if (cp <= 0x10FFFFu) {
        out.push_back(static_cast<char>(0xF0u | (cp >> 18)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 12) & 0x3Fu)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3Fu)));
        out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
    }
}

bool skipWhitespace(std::string_view s, std::size_t& p) {
    while (p < s.size() && (s[p] == ' ' || s[p] == '\t' || s[p] == '\r' || s[p] == '\n')) ++p;
    return p < s.size();
}

bool parseJsonHex4(std::string_view s, std::size_t& p, unsigned int& out) {
    if (p + 4 > s.size()) return false;
    unsigned int val = 0;
    for (int i = 0; i < 4; ++i) {
        const char ch = s[p + static_cast<std::size_t>(i)];
        if (!isHexDigit(ch)) return false;
        val = (val << 4) | static_cast<unsigned int>(hexValue(ch));
    }
    p += 4;
    out = val;
    return true;
}

bool parseJsonString(std::string_view s, std::size_t& p, std::string* decodedOut) {
    if (p >= s.size() || s[p] != '"') return false;
    ++p;
    if (decodedOut) decodedOut->clear();
    while (p < s.size()) {
        const unsigned char uc = static_cast<unsigned char>(s[p++]);
        if (uc == '"') return true;
        if (uc < 0x20u) return false;
        if (uc == '\\') {
            if (p >= s.size()) return false;
            const char e = s[p++];
            switch (e) {
                case '"':  if (decodedOut) decodedOut->push_back('"'); break;
                case '\\': if (decodedOut) decodedOut->push_back('\\'); break;
                case '/':  if (decodedOut) decodedOut->push_back('/'); break;
                case 'b':  if (decodedOut) decodedOut->push_back('\b'); break;
                case 'f':  if (decodedOut) decodedOut->push_back('\f'); break;
                case 'n':  if (decodedOut) decodedOut->push_back('\n'); break;
                case 'r':  if (decodedOut) decodedOut->push_back('\r'); break;
                case 't':  if (decodedOut) decodedOut->push_back('\t'); break;
                case 'u': {
                    unsigned int cp = 0;
                    if (!parseJsonHex4(s, p, cp)) return false;
                    if (cp >= 0xD800u && cp <= 0xDBFFu) {
                        if (p + 2 <= s.size() && s[p] == '\\' && s[p + 1] == 'u') {
                            std::size_t p2 = p + 2;
                            unsigned int low = 0;
                            if (parseJsonHex4(s, p2, low) && low >= 0xDC00u && low <= 0xDFFFu) {
                                p = p2;
                                cp = 0x10000u + (((cp - 0xD800u) << 10) | (low - 0xDC00u));
                            } else {
                                return false;
                            }
                        } else {
                            return false;
                        }
                    } else if (cp >= 0xDC00u && cp <= 0xDFFFu) {
                        return false;
                    }
                    if (decodedOut) appendUtf8Codepoint(*decodedOut, cp);
                    break;
                }
                default:
                    return false;
            }
        } else {
            if (decodedOut) decodedOut->push_back(static_cast<char>(uc));
        }
    }
    return false;
}

bool parseJsonNumber(std::string_view s, std::size_t& p) {
    if (p < s.size() && s[p] == '-') ++p;
    if (p >= s.size()) return false;
    if (s[p] == '0') {
        ++p;
    } else if (s[p] >= '1' && s[p] <= '9') {
        while (p < s.size() && s[p] >= '0' && s[p] <= '9') ++p;
    } else {
        return false;
    }
    if (p < s.size() && s[p] == '.') {
        ++p;
        if (p >= s.size() || s[p] < '0' || s[p] > '9') return false;
        while (p < s.size() && s[p] >= '0' && s[p] <= '9') ++p;
    }
    if (p < s.size() && (s[p] == 'e' || s[p] == 'E')) {
        ++p;
        if (p < s.size() && (s[p] == '+' || s[p] == '-')) ++p;
        if (p >= s.size() || s[p] < '0' || s[p] > '9') return false;
        while (p < s.size() && s[p] >= '0' && s[p] <= '9') ++p;
    }
    return true;
}

bool parseJsonValue(std::string_view s, std::size_t& p, int depth);

bool parseJsonArray(std::string_view s, std::size_t& p, int depth) {
    if (depth > kMaxJsonNestingDepth || p >= s.size() || s[p] != '[') return false;
    ++p;
    if (!skipWhitespace(s, p)) return false;
    if (s[p] == ']') {
        ++p;
        return true;
    }
    for (;;) {
        if (!parseJsonValue(s, p, depth + 1)) return false;
        if (!skipWhitespace(s, p)) return false;
        if (s[p] == ']') {
            ++p;
            return true;
        }
        if (s[p] != ',') return false;
        ++p;
        if (!skipWhitespace(s, p)) return false;
    }
}

bool parseJsonObject(std::string_view s, std::size_t& p, int depth) {
    if (depth > kMaxJsonNestingDepth || p >= s.size() || s[p] != '{') return false;
    ++p;
    if (!skipWhitespace(s, p)) return false;
    if (s[p] == '}') {
        ++p;
        return true;
    }
    for (;;) {
        if (!parseJsonString(s, p, nullptr)) return false;
        if (!skipWhitespace(s, p) || s[p] != ':') return false;
        ++p;
        if (!parseJsonValue(s, p, depth + 1)) return false;
        if (!skipWhitespace(s, p)) return false;
        if (s[p] == '}') {
            ++p;
            return true;
        }
        if (s[p] != ',') return false;
        ++p;
        if (!skipWhitespace(s, p)) return false;
    }
}

bool parseJsonValue(std::string_view s, std::size_t& p, int depth) {
    if (depth > kMaxJsonNestingDepth || !skipWhitespace(s, p)) return false;
    const char c = s[p];
    if (c == '"') return parseJsonString(s, p, nullptr);
    if (c == '{') return parseJsonObject(s, p, depth);
    if (c == '[') return parseJsonArray(s, p, depth);
    if (c == 't') {
        if (s.substr(p, 4) == "true") { p += 4; return true; }
        return false;
    }
    if (c == 'f') {
        if (s.substr(p, 5) == "false") { p += 5; return true; }
        return false;
    }
    if (c == 'n') {
        if (s.substr(p, 4) == "null") { p += 4; return true; }
        return false;
    }
    if (c == '-' || (c >= '0' && c <= '9')) return parseJsonNumber(s, p);
    return false;
}

bool hasModelSegmentPrefix(std::string_view lower, std::string_view prefix) {
    std::size_t pos = 0;
    for (;;) {
        if (lower.substr(pos, prefix.size()) == prefix) {
            return true;
        }
        const std::size_t slash = lower.find('/', pos);
        if (slash == std::string_view::npos || slash + 1 >= lower.size()) break;
        pos = slash + 1;
    }
    return false;
}

std::string defaultUrlForProvider(std::string_view provider) {
    if (provider == "deepseek") return "https://api.deepseek.com/chat/completions";
    if (provider == "openai") return "https://api.openai.com/v1/chat/completions";
    if (provider == "openai_compat") return "https://openrouter.ai/api/v1/chat/completions";
    return "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
}

std::string defaultModelForProvider(std::string_view provider) {
    if (provider == "deepseek") return "deepseek-chat";
    if (provider == "openai") return "gpt-4o";
    if (provider == "openai_compat") return "google/gemini-2.5-flash";
    return "gemini-2.5-flash";
}

bool isNonChatModelIdLower(std::string_view lower) {
    static constexpr std::array<std::string_view, 21> kBlockedTokens = {
        "embedding", "embed", "imagen", "veo", "aqa",
        "tts", "whisper", "dall-e", "moderation", "transcribe",
        "realtime", "lyria", "babbage", "davinci", "rerank",
        "text-search", "code-search", "-audio", "native-audio",
        "image-preview", "image-generation"
    };
    for (std::string_view tok : kBlockedTokens) {
        if (lower.find(tok) != std::string_view::npos) return true;
    }
    return false;
}

int scoreChatModelIdLower(std::string_view lower) {
    // Im mniejszy wynik, tym wyzej w rankingu rekomendacji
    auto matchesBase = [&](std::string_view base) {
        return lower == base || endsWithAscii(lower, std::string("/") + std::string(base));
    };
    int score = 500;
    if (matchesBase("gemini-2.5-flash") || lower.find("gemini-2.5-flash") != std::string_view::npos) score = 10;
    else if (matchesBase("gemini-3-flash") || lower.find("gemini-3-flash") != std::string_view::npos) score = 15;
    else if (matchesBase("gemini-2.5-pro") || lower.find("gemini-2.5-pro") != std::string_view::npos) score = 20;
    else if (matchesBase("gemini-3-pro") || lower.find("gemini-3-pro") != std::string_view::npos) score = 25;
    else if (matchesBase("deepseek-chat") || lower.find("deepseek-chat") != std::string_view::npos) score = 30;
    else if (matchesBase("deepseek-reasoner") || lower.find("deepseek-reasoner") != std::string_view::npos) score = 35;
    else if (matchesBase("gpt-4.1") || lower.find("gpt-4.1") != std::string_view::npos) score = 40;
    else if (matchesBase("gpt-4o") || lower.find("gpt-4o") != std::string_view::npos) score = 45;
    else if (matchesBase("o4-mini") || lower.find("o4-mini") != std::string_view::npos) score = 50;
    else if (matchesBase("o3-mini") || lower.find("o3-mini") != std::string_view::npos) score = 55;
    else if (lower.find("claude-sonnet-4") != std::string_view::npos) score = 60;
    else if (lower.find("claude-3.7-sonnet") != std::string_view::npos || lower.find("claude-3-7-sonnet") != std::string_view::npos) score = 65;
    else if (lower.find("claude-3.5-sonnet") != std::string_view::npos || lower.find("claude-3-5-sonnet") != std::string_view::npos) score = 70;
    else if (lower.find("gemini-2.0-flash") != std::string_view::npos) score = 80;
    else if (lower.find("gemini") != std::string_view::npos) score = 120;
    else if (lower.find("deepseek") != std::string_view::npos) score = 130;
    else if (lower.find("gpt-4") != std::string_view::npos || hasModelSegmentPrefix(lower, "o4") || hasModelSegmentPrefix(lower, "o3")) score = 140;
    else if (lower.find("claude") != std::string_view::npos) score = 150;
    else if (lower.find("llama") != std::string_view::npos || lower.find("qwen") != std::string_view::npos || lower.find("mistral") != std::string_view::npos) score = 180;

    if (lower.find("-lite") != std::string_view::npos) score += 25;
    if (lower.find("-preview") != std::string_view::npos) score += 8;
    if (lower.find("-exp") != std::string_view::npos) score += 12;
    if (lower.find("thinking") != std::string_view::npos) score += 15;
    return score;
}

void collectModelIdsFromArray(std::string_view arrayJson, std::string_view preferredField, std::string_view fallbackField, std::vector<std::string>& out) {
    std::size_t p = 0;
    if (!skipWhitespace(arrayJson, p) || arrayJson[p] != '[') return;
    ++p;
    if (!skipWhitespace(arrayJson, p) || arrayJson[p] == ']') return;

    for (;;) {
        const std::size_t itemStart = p;
        if (!parseJsonValue(arrayJson, p, 1)) return;
        const std::string_view item = arrayJson.substr(itemStart, p - itemStart);
        if (!item.empty() && item.front() == '{') {
            std::string val;
            if ((extractJsonStringField(item, preferredField, val) && !val.empty()) ||
                (!fallbackField.empty() && extractJsonStringField(item, fallbackField, val) && !val.empty())) {
                if (val.size() > 7 && toLowerCopy(val.substr(0, 7)) == "models/") {
                    val.erase(0, 7);
                }
                while (!val.empty() && (val.front() == ' ' || val.front() == '\t')) val.erase(val.begin());
                while (!val.empty() && (val.back() == ' ' || val.back() == '\t')) val.pop_back();
                if (!val.empty() && val.size() <= 160) {
                    out.push_back(std::move(val));
                }
            }
        }
        if (!skipWhitespace(arrayJson, p)) return;
        if (arrayJson[p] == ']') return;
        if (arrayJson[p] != ',') return;
        ++p;
        if (!skipWhitespace(arrayJson, p)) return;
    }
}

std::string sanitizeCurlConfigValue(std::string_view s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (char c : s) {
        if (c == '\\' || c == '"') out.push_back('\\');
        if (c == '\r' || c == '\n' || c == '\0') continue;
        out.push_back(c);
    }
    return out;
}

AiHttpResult performHttpsJsonRequest(
    bool isPost,
    std::string_view url,
    std::string_view bearerToken,
    std::string_view utf8JsonBody,
    int timeoutMs) {
    AiHttpResult res;
    if (timeoutMs < 1000) timeoutMs = 1000;
    if (timeoutMs > 120000) timeoutMs = 120000;

#ifdef _WIN32
    const std::wstring wUrl = utf8ToWide(url);
    URL_COMPONENTS uc{};
    uc.dwStructSize = sizeof(uc);
    std::wstring hostBuf(256, L'\0');
    std::wstring pathBuf(2048, L'\0');
    uc.lpszHostName = hostBuf.data();
    uc.dwHostNameLength = static_cast<DWORD>(hostBuf.size());
    uc.lpszUrlPath = pathBuf.data();
    uc.dwUrlPathLength = static_cast<DWORD>(pathBuf.size());
    if (!::WinHttpCrackUrl(wUrl.c_str(), static_cast<DWORD>(wUrl.size()), 0, &uc)) {
        res.error = "Nieprawidlowy adres URL API.";
        return res;
    }
    hostBuf.resize(uc.dwHostNameLength);
    pathBuf.resize(uc.dwUrlPathLength);
    if (uc.dwExtraInfoLength > 0 && uc.lpszExtraInfo != nullptr) {
        pathBuf.append(uc.lpszExtraInfo, uc.dwExtraInfoLength);
    }

    WinHttpHandleAi hSession(::WinHttpOpen(
        L"ApkaGitarowa-AI/1.0",
        WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
        WINHTTP_NO_PROXY_NAME,
        WINHTTP_NO_PROXY_BYPASS,
        0));
    if (!hSession.handle) {
        res.error = "Nie udalo sie uruchomic WinHTTP.";
        return res;
    }
    WinHttpHandleAi hConnect(::WinHttpConnect(hSession.handle, hostBuf.c_str(), uc.nPort, 0));
    if (!hConnect.handle) {
        res.error = "Nie udalo sie polaczyc z hostem API.";
        return res;
    }
    WinHttpHandleAi hRequest(::WinHttpOpenRequest(
        hConnect.handle,
        isPost ? L"POST" : L"GET",
        pathBuf.empty() ? L"/" : pathBuf.c_str(),
        nullptr,
        WINHTTP_NO_REFERER,
        WINHTTP_DEFAULT_ACCEPT_TYPES,
        WINHTTP_FLAG_SECURE));
    if (!hRequest.handle) {
        res.error = "Nie udalo sie utworzyc zadania HTTPS.";
        return res;
    }
    ::WinHttpSetTimeouts(hRequest.handle, 10000, 10000, 15000, timeoutMs);

    std::wstring headers = isPost
        ? L"Content-Type: application/json; charset=utf-8\r\n"
        : L"Accept: application/json\r\n";
    if (!bearerToken.empty()) {
        headers += L"Authorization: Bearer " + utf8ToWide(bearerToken) + L"\r\n";
    }
    const BOOL sent = ::WinHttpSendRequest(
        hRequest.handle,
        headers.c_str(),
        static_cast<DWORD>(headers.size()),
        isPost ? const_cast<char*>(utf8JsonBody.data()) : WINHTTP_NO_REQUEST_DATA,
        isPost ? static_cast<DWORD>(utf8JsonBody.size()) : 0,
        isPost ? static_cast<DWORD>(utf8JsonBody.size()) : 0,
        0);
    if (!sent || !::WinHttpReceiveResponse(hRequest.handle, nullptr)) {
        res.error = "Przekroczony czas oczekiwania lub blad polaczenia HTTPS.";
        return res;
    }

    DWORD statusCode = 0;
    DWORD statusSize = sizeof(statusCode);
    ::WinHttpQueryHeaders(
        hRequest.handle,
        WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
        WINHTTP_HEADER_NAME_BY_INDEX,
        &statusCode,
        &statusSize,
        WINHTTP_NO_HEADER_INDEX);
    res.httpStatus = static_cast<int>(statusCode);

    std::string body;
    for (;;) {
        DWORD avail = 0;
        if (!::WinHttpQueryDataAvailable(hRequest.handle, &avail) || avail == 0) break;
        const std::size_t toRead = std::min<std::size_t>(avail, kMaxAiResponseBytes - body.size());
        if (toRead == 0) break;
        std::vector<char> buf(toRead);
        DWORD readBytes = 0;
        if (!::WinHttpReadData(hRequest.handle, buf.data(), static_cast<DWORD>(toRead), &readBytes) || readBytes == 0) {
            break;
        }
        body.append(buf.data(), readBytes);
    }
    res.body = std::move(body);
    res.ok = (res.httpStatus >= 200 && res.httpStatus < 300);
    if (!res.ok) res.error = describeAiHttpErrorPl(res.httpStatus, "");
    return res;
#else
    struct TempFileGuard {
        std::string p;
        int fd = -1;
        ~TempFileGuard() {
            if (fd >= 0) ::close(fd);
            if (!p.empty()) ::unlink(p.c_str());
        }
    } tmpGuard;

    if (isPost) {
        char tmpPath[] = "/tmp/gitara_ai_req_XXXXXX";
        const int tmpFd = ::mkstemp(tmpPath);
        if (tmpFd < 0) {
            res.error = "Nie udalo sie utworzyc pliku tymczasowego dla zapytania AI.";
            return res;
        }
        ::fchmod(tmpFd, S_IRUSR | S_IWUSR);
        tmpGuard.p = tmpPath;
        tmpGuard.fd = tmpFd;

        std::size_t written = 0;
        while (written < utf8JsonBody.size()) {
            const ssize_t w = ::write(tmpFd, utf8JsonBody.data() + written, utf8JsonBody.size() - written);
            if (w < 0) {
                if (errno == EINTR) continue;
                res.error = "Blad zapisu ciala zadania AI.";
                return res;
            }
            if (w == 0) {
                res.error = "Blad zapisu ciala zadania AI.";
                return res;
            }
            written += static_cast<std::size_t>(w);
        }
        ::close(tmpFd);
        tmpGuard.fd = -1;
    }

    int inPipe[2] = { -1, -1 };
    int outPipe[2] = { -1, -1 };
    int errPipe[2] = { -1, -1 };
    auto closePair = [](int p[2]) {
        if (p[0] >= 0) { ::close(p[0]); p[0] = -1; }
        if (p[1] >= 0) { ::close(p[1]); p[1] = -1; }
    };
    if (::pipe(inPipe) != 0 || ::pipe(outPipe) != 0 || ::pipe(errPipe) != 0) {
        closePair(inPipe);
        closePair(outPipe);
        closePair(errPipe);
        res.error = "Blad tworzenia potokow dla klienta HTTPS.";
        return res;
    }

    const std::string maxTimeSec = std::to_string(std::max(1, (timeoutMs + 999) / 1000));
    const char* methodArg = isPost ? "POST" : "GET";
    const pid_t pid = ::fork();
    if (pid < 0) {
        closePair(inPipe);
        closePair(outPipe);
        closePair(errPipe);
        res.error = "Blad uruchomienia klienta curl.";
        return res;
    }
    if (pid == 0) {
        ::dup2(inPipe[0], STDIN_FILENO);
        ::dup2(outPipe[1], STDOUT_FILENO);
        ::dup2(errPipe[1], STDERR_FILENO);
        closePair(inPipe);
        closePair(outPipe);
        closePair(errPipe);
        char* const argv[] = {
            const_cast<char*>("curl"),
            const_cast<char*>("-sS"),
            const_cast<char*>("--connect-timeout"),
            const_cast<char*>("10"),
            const_cast<char*>("--max-time"),
            const_cast<char*>(maxTimeSec.c_str()),
            const_cast<char*>("--request"),
            const_cast<char*>(methodArg),
            const_cast<char*>("--config"),
            const_cast<char*>("-"),
            const_cast<char*>("--write-out"),
            const_cast<char*>("\n__GITARA_HTTP_CODE__:%{http_code}"),
            nullptr
        };
        ::execvp("curl", argv);
        ::_exit(127);
    }

    ::close(inPipe[0]); inPipe[0] = -1;
    ::close(outPipe[1]); outPipe[1] = -1;
    ::close(errPipe[1]); errPipe[1] = -1;

    std::ostringstream cfgStream;
    cfgStream << "url = \"" << sanitizeCurlConfigValue(url) << "\"\n";
    if (isPost) {
        cfgStream << "header = \"Content-Type: application/json; charset=utf-8\"\n";
    } else {
        cfgStream << "header = \"Accept: application/json\"\n";
    }
    if (!bearerToken.empty()) {
        cfgStream << "header = \"Authorization: Bearer " << sanitizeCurlConfigValue(bearerToken) << "\"\n";
    }
    if (isPost && !tmpGuard.p.empty()) {
        cfgStream << "data-binary = \"@" << tmpGuard.p << "\"\n";
    }
    const std::string cfgStr = cfgStream.str();
    std::size_t cSent = 0;
    while (cSent < cfgStr.size()) {
        const ssize_t w = ::write(inPipe[1], cfgStr.data() + cSent, cfgStr.size() - cSent);
        if (w < 0) {
            if (errno == EINTR) continue;
            break;
        }
        if (w == 0) break;
        cSent += static_cast<std::size_t>(w);
    }
    ::close(inPipe[1]); inPipe[1] = -1;

    std::string rawOut;
    std::string rawErr;
    char buf[8192];
    bool outOpen = true;
    bool errOpen = true;
    while (outOpen || errOpen) {
        struct pollfd fds[2]{};
        nfds_t nfds = 0;
        if (outOpen) {
            fds[nfds].fd = outPipe[0];
            fds[nfds].events = POLLIN;
            ++nfds;
        }
        if (errOpen) {
            fds[nfds].fd = errPipe[0];
            fds[nfds].events = POLLIN;
            ++nfds;
        }
        const int pr = ::poll(fds, nfds, -1);
        if (pr < 0) {
            if (errno == EINTR) continue;
            break;
        }
        for (nfds_t i = 0; i < nfds; ++i) {
            if ((fds[i].revents & (POLLIN | POLLHUP | POLLERR)) == 0) continue;
            const ssize_t n = ::read(fds[i].fd, buf, sizeof(buf));
            if (n < 0) {
                if (errno == EINTR) continue;
                if (fds[i].fd == outPipe[0]) outOpen = false;
                else errOpen = false;
                continue;
            }
            if (n == 0) {
                if (fds[i].fd == outPipe[0]) outOpen = false;
                else errOpen = false;
                continue;
            }
            const std::size_t chunk = static_cast<std::size_t>(n);
            if (fds[i].fd == outPipe[0]) {
                if (rawOut.size() < kMaxAiResponseBytes) {
                    const std::size_t keep = std::min(chunk, kMaxAiResponseBytes - rawOut.size());
                    rawOut.append(buf, keep);
                }
            } else {
                if (rawErr.size() < kMaxAiStderrBytes) {
                    const std::size_t keep = std::min(chunk, kMaxAiStderrBytes - rawErr.size());
                    rawErr.append(buf, keep);
                }
            }
        }
    }
    ::close(outPipe[0]);
    ::close(errPipe[0]);

    int exitStatus = 0;
    while (::waitpid(pid, &exitStatus, 0) < 0 && errno == EINTR) {}

    constexpr std::string_view kMarker = "\n__GITARA_HTTP_CODE__:";
    const std::size_t mPos = rawOut.rfind(kMarker);
    if (mPos != std::string::npos) {
        const std::string codeStr = rawOut.substr(mPos + kMarker.size());
        res.httpStatus = std::atoi(codeStr.c_str());
        res.body = rawOut.substr(0, mPos);
    } else {
        res.body = std::move(rawOut);
    }

    if (WIFEXITED(exitStatus) && WEXITSTATUS(exitStatus) == 127) {
        res.error = "Nie znaleziono systemowego klienta curl.";
        return res;
    }
    if (!WIFEXITED(exitStatus) || WEXITSTATUS(exitStatus) != 0) {
        std::string errMsg = rawErr;
        while (!errMsg.empty() && (errMsg.back() == '\n' || errMsg.back() == '\r' || errMsg.back() == ' ')) {
            errMsg.pop_back();
        }
        res.error = describeAiHttpErrorPl(
            res.httpStatus,
            res.httpStatus == 0
                ? (errMsg.empty() ? "Przekroczony czas oczekiwania lub blad polaczenia HTTPS." : errMsg)
                : errMsg);
        return res;
    }
    res.ok = (res.httpStatus >= 200 && res.httpStatus < 300);
    if (!res.ok) res.error = describeAiHttpErrorPl(res.httpStatus, "");
    return res;
#endif
}

#ifdef _WIN32
std::wstring utf8ToWide(std::string_view s) {
    if (s.empty()) return {};
    const int n = ::MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
    if (n <= 0) return {};
    std::wstring out(static_cast<std::size_t>(n), L'\0');
    ::MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), n);
    return out;
}

struct WinHttpHandleAi {
    HINTERNET handle = nullptr;
    WinHttpHandleAi() = default;
    explicit WinHttpHandleAi(HINTERNET h) noexcept : handle(h) {}
    ~WinHttpHandleAi() {
        if (handle) ::WinHttpCloseHandle(handle);
    }
    WinHttpHandleAi(const WinHttpHandleAi&) = delete;
    WinHttpHandleAi& operator=(const WinHttpHandleAi&) = delete;
};
#endif

} // namespace

std::string jsonEscapeAi(std::string_view s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (unsigned char c : s) {
        switch (c) {
            case '"':  out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\f': out += "\\f"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) {
                    char buf[8];
                    std::snprintf(buf, sizeof(buf), "\\u%04x", c);
                    out += buf;
                } else {
                    out.push_back(static_cast<char>(c));
                }
        }
    }
    return out;
}

bool extractJsonTopLevelFieldRaw(std::string_view json, std::string_view key, std::string_view& outValue) {
    std::size_t p = 0;
    if (!skipWhitespace(json, p) || json[p] != '{') return false;
    ++p;
    if (!skipWhitespace(json, p) || json[p] == '}') return false;

    std::string curKey;
    for (;;) {
        if (!parseJsonString(json, p, &curKey)) return false;
        if (!skipWhitespace(json, p) || json[p] != ':') return false;
        ++p;
        if (!skipWhitespace(json, p)) return false;
        const std::size_t valStart = p;
        if (!parseJsonValue(json, p, 1)) return false;
        const std::size_t valEnd = p;
        if (curKey == key) {
            outValue = json.substr(valStart, valEnd - valStart);
            return true;
        }
        if (!skipWhitespace(json, p)) return false;
        if (json[p] == '}') return false;
        if (json[p] != ',') return false;
        ++p;
        if (!skipWhitespace(json, p)) return false;
    }
}

bool extractJsonStringField(std::string_view json, std::string_view key, std::string& out) {
    std::string_view raw;
    if (!extractJsonTopLevelFieldRaw(json, key, raw)) return false;
    std::size_t p = 0;
    std::string decoded;
    if (!parseJsonString(raw, p, &decoded) || p != raw.size()) return false;
    out = std::move(decoded);
    return true;
}

bool extractJsonBoolField(std::string_view json, std::string_view key, bool& out) {
    std::string_view raw;
    if (!extractJsonTopLevelFieldRaw(json, key, raw)) return false;
    if (raw == "true") { out = true; return true; }
    if (raw == "false") { out = false; return true; }
    return false;
}

bool isValidJsonObjectOrArray(std::string_view text) {
    std::size_t p = 0;
    if (!skipWhitespace(text, p)) return false;
    if (text[p] != '{' && text[p] != '[') return false;
    if (!parseJsonValue(text, p, 0)) return false;
    skipWhitespace(text, p);
    return p == text.size();
}

bool isReasoningModelName(std::string_view model) {
    const std::string lower = toLowerCopy(model);
    return lower.find("reasoner") != std::string::npos ||
           lower.find("r1") != std::string::npos ||
           lower.find("thinking") != std::string::npos ||
           lower.find("gemini-2.5-flash") != std::string::npos ||
           lower.find("gemini-2.5-pro") != std::string::npos ||
           lower.find("gemini-3") != std::string::npos ||
           hasModelSegmentPrefix(lower, "o1") ||
           hasModelSegmentPrefix(lower, "o3") ||
           hasModelSegmentPrefix(lower, "o4");
}

bool isAllowedAiEndpointUrl(std::string_view url, bool allowCustomHost) {
    if (url.empty() || url.size() > 512) return false;
    for (unsigned char c : url) {
        if (c <= 0x20 || c == 0x7f) return false;
    }
    const std::string host = extractHostFromHttpsUrl(url);
    if (host.empty()) return false;
    if (isBlockedHost(host)) return false;
    if (allowCustomHost) return true;
    for (std::string_view allowed : kDefaultAllowedHosts) {
        if (host == allowed) return true;
    }
    return false;
}

std::string maskApiKey(std::string_view key) {
    if (key.empty()) return "";
    if (key.size() < 10) return "****";
    return std::string(key.substr(0, 4)) + "..." + std::string(key.substr(key.size() - 4));
}

std::string describeAiHttpErrorPl(int httpStatus, std::string_view rawError) {
    if (httpStatus == 401 || httpStatus == 403) {
        return "Bledny klucz API lub brak uprawnien (HTTP " + std::to_string(httpStatus) + ").";
    }
    if (httpStatus == 402) {
        return "Brak srodkow na koncie API (HTTP 402 — np. DeepSeek wymaga doladowania salda).";
    }
    if (httpStatus == 404) {
        return "Nie znaleziono endpointu lub modelu (HTTP 404). Sprawdz URL i nazwe modelu.";
    }
    if (httpStatus == 429) {
        return "Przekroczony limit zapytan API (HTTP 429). Odczekaj chwile i sprobuj ponownie.";
    }
    if (httpStatus >= 500 && httpStatus < 600) {
        return "Serwer dostawcy AI chwilowo niedostepny (HTTP " + std::to_string(httpStatus) + ").";
    }
    if (!rawError.empty()) return std::string(rawError);
    return "Nie udalo sie polaczyc z API AI (HTTP " + std::to_string(httpStatus) + ").";
}

AiConfig loadAiConfig(const std::filesystem::path& dataDir) {
    AiConfig cfg;
    const auto path = dataDir / "ai_config.json";
    std::ifstream ifs(path, std::ios::binary);
    if (!ifs.is_open()) return cfg;
    std::ostringstream oss;
    oss << ifs.rdbuf();
    const std::string text = oss.str();

    std::string v;
    bool b = false;
    if (extractJsonStringField(text, "provider", v) && !v.empty()) cfg.provider = v;
    if (extractJsonStringField(text, "baseUrl", v) && !v.empty()) cfg.baseUrl = v;
    else cfg.baseUrl = defaultUrlForProvider(cfg.provider);
    if (extractJsonStringField(text, "model", v) && !v.empty()) cfg.model = v;
    else cfg.model = defaultModelForProvider(cfg.provider);
    if (extractJsonStringField(text, "apiKey", v)) cfg.apiKey = v;
    if (extractJsonBoolField(text, "allowCustomHost", b)) cfg.allowCustomHost = b;
    return cfg;
}

bool saveAiConfig(const std::filesystem::path& dataDir, const AiConfig& cfg) {
    std::error_code ec;
    if (!dataDir.empty()) std::filesystem::create_directories(dataDir, ec);
    const auto path = dataDir / "ai_config.json";
    const auto tmpPath = dataDir / "ai_config.json.tmp";
    std::ostringstream oss;
    oss << "{\n"
        << "  \"provider\": \"" << jsonEscapeAi(cfg.provider) << "\",\n"
        << "  \"baseUrl\": \"" << jsonEscapeAi(cfg.baseUrl) << "\",\n"
        << "  \"model\": \"" << jsonEscapeAi(cfg.model) << "\",\n"
        << "  \"allowCustomHost\": " << (cfg.allowCustomHost ? "true" : "false") << ",\n"
        << "  \"apiKey\": \"" << jsonEscapeAi(cfg.apiKey) << "\"\n"
        << "}\n";
    const std::string content = oss.str();

#ifdef _WIN32
    bool wroteTmp = false;
    {
        std::ofstream ofs(tmpPath, std::ios::binary | std::ios::trunc);
        if (!ofs.is_open()) return false;
        ofs.write(content.data(), static_cast<std::streamsize>(content.size()));
        ofs.flush();
        wroteTmp = ofs.good();
    }
    if (!wroteTmp) {
        std::error_code rmEc;
        std::filesystem::remove(tmpPath, rmEc);
        return false;
    }
    if (!::MoveFileExW(tmpPath.wstring().c_str(), path.wstring().c_str(),
                       MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        std::error_code rmEc;
        std::filesystem::remove(tmpPath, rmEc);
        return false;
    }
    return true;
#else
    const int fd = ::open(tmpPath.c_str(), O_WRONLY | O_CREAT | O_TRUNC, S_IRUSR | S_IWUSR);
    if (fd < 0) return false;
    ::fchmod(fd, S_IRUSR | S_IWUSR);

    std::size_t written = 0;
    while (written < content.size()) {
        const ssize_t w = ::write(fd, content.data() + written, content.size() - written);
        if (w < 0) {
            if (errno == EINTR) continue;
            ::close(fd);
            ::unlink(tmpPath.c_str());
            return false;
        }
        if (w == 0) {
            ::close(fd);
            ::unlink(tmpPath.c_str());
            return false;
        }
        written += static_cast<std::size_t>(w);
    }
    if (::fsync(fd) != 0) {
        ::close(fd);
        ::unlink(tmpPath.c_str());
        return false;
    }
    if (::close(fd) != 0) {
        ::unlink(tmpPath.c_str());
        return false;
    }
    std::filesystem::rename(tmpPath, path, ec);
    if (ec) {
        ::unlink(tmpPath.c_str());
        return false;
    }
    ::chmod(path.c_str(), S_IRUSR | S_IWUSR);
    return true;
#endif
}

std::string buildAiConfigPublicJson(const AiConfig& cfg) {
    std::ostringstream oss;
    oss << "{\"ok\":true"
        << ",\"provider\":\"" << jsonEscapeAi(cfg.provider) << "\""
        << ",\"baseUrl\":\"" << jsonEscapeAi(cfg.baseUrl) << "\""
        << ",\"model\":\"" << jsonEscapeAi(cfg.model) << "\""
        << ",\"allowCustomHost\":" << (cfg.allowCustomHost ? "true" : "false")
        << ",\"hasApiKey\":" << (cfg.apiKey.empty() ? "false" : "true")
        << ",\"maskedKey\":\"" << jsonEscapeAi(maskApiKey(cfg.apiKey)) << "\"}";
    return oss.str();
}

std::string deriveAiModelsEndpointUrl(std::string_view chatCompletionsUrl) {
    while (!chatCompletionsUrl.empty() && (chatCompletionsUrl.front() == ' ' || chatCompletionsUrl.front() == '\t')) {
        chatCompletionsUrl.remove_prefix(1);
    }
    while (!chatCompletionsUrl.empty() && (chatCompletionsUrl.back() == ' ' || chatCompletionsUrl.back() == '\t')) {
        chatCompletionsUrl.remove_suffix(1);
    }
    const std::size_t qPos = chatCompletionsUrl.find_first_of("?#");
    std::string base = std::string((qPos == std::string_view::npos) ? chatCompletionsUrl : chatCompletionsUrl.substr(0, qPos));
    while (!base.empty() && base.back() == '/') base.pop_back();
    if (base.empty()) return {};

    const std::string lower = toLowerCopy(base);
    constexpr std::string_view kChatSfx = "/chat/completions";
    constexpr std::string_view kCompSfx = "/completions";
    constexpr std::string_view kModelsSfx = "/models";
    if (endsWithAscii(lower, kChatSfx)) {
        base.resize(base.size() - kChatSfx.size());
        return base + "/models";
    }
    if (endsWithAscii(lower, kCompSfx)) {
        base.resize(base.size() - kCompSfx.size());
        return base + "/models";
    }
    if (endsWithAscii(lower, kModelsSfx)) {
        return base;
    }
    return base + "/models";
}

std::vector<std::string> extractChatModelIdsFromApiResponse(std::string_view jsonBody) {
    std::vector<std::string> rawIds;
    std::string_view dataArr;
    if (extractJsonTopLevelFieldRaw(jsonBody, "data", dataArr) && !dataArr.empty() && dataArr.front() == '[') {
        collectModelIdsFromArray(dataArr, "id", "name", rawIds);
    }
    std::string_view modelsArr;
    if (extractJsonTopLevelFieldRaw(jsonBody, "models", modelsArr) && !modelsArr.empty() && modelsArr.front() == '[') {
        collectModelIdsFromArray(modelsArr, "name", "id", rawIds);
    }

    // Deduplikacja bez wzgledu na wielkosc liter (zachowuje oryginalna pisownie)
    std::vector<std::string> deduped;
    std::vector<std::string> dedupedLower;
    deduped.reserve(rawIds.size());
    dedupedLower.reserve(rawIds.size());
    for (std::string& id : rawIds) {
        std::string low = toLowerCopy(id);
        if (std::find(dedupedLower.begin(), dedupedLower.end(), low) == dedupedLower.end()) {
            dedupedLower.push_back(std::move(low));
            deduped.push_back(std::move(id));
        }
    }

    std::vector<std::string> filtered;
    filtered.reserve(deduped.size());
    for (std::size_t i = 0; i < deduped.size(); ++i) {
        if (!isNonChatModelIdLower(dedupedLower[i])) {
            filtered.push_back(deduped[i]);
        }
    }
    std::vector<std::string> result = filtered.empty() ? std::move(deduped) : std::move(filtered);

    std::sort(result.begin(), result.end(), [](const std::string& a, const std::string& b) {
        const std::string la = toLowerCopy(a);
        const std::string lb = toLowerCopy(b);
        const int sa = scoreChatModelIdLower(la);
        const int sb = scoreChatModelIdLower(lb);
        if (sa != sb) return sa < sb;
        if (a.size() != b.size()) return a.size() < b.size();
        return la < lb;
    });
    if (result.size() > 120u) result.resize(120u);
    return result;
}

AiHttpResult getJsonHttps(
    std::string_view url,
    std::string_view bearerToken,
    int timeoutMs) {
    return performHttpsJsonRequest(false, url, bearerToken, "", timeoutMs);
}

AiHttpResult postJsonHttps(
    std::string_view url,
    std::string_view bearerToken,
    std::string_view utf8JsonBody,
    int timeoutMs) {
    return performHttpsJsonRequest(true, url, bearerToken, utf8JsonBody, timeoutMs);
}

} // namespace gitara::platform
