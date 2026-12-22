#pragma once

#include <string>
#include <string_view>

namespace gitara::platform {

/// Ochrona lokalnego API HTTP przed żądaniami z obcych stron otwartych w przeglądarce
/// (CSRF oraz DNS rebinding). Czysta logika bez gniazd, aby dało się ją testować.

struct RequestInfo {
    std::string_view method;
    std::string_view path;
    std::string_view host;
    std::string_view origin;
    std::string_view secFetchSite;
    std::string_view token;
};

enum class RequestVerdict {
    Allow,
    Forbidden,
    MethodNotAllowed
};

/// Zwraca wartość nagłówka (bez rozróżniania wielkości liter w nazwie) lub pusty widok.
/// `headerBlock` to linia żądania wraz z nagłówkami, bez ciała.
[[nodiscard]] std::string_view findHeaderValue(std::string_view headerBlock, std::string_view name) noexcept;

/// Endpointy zmieniające stan aplikacji lub dane na dysku: tylko POST z tokenem sesji.
[[nodiscard]] bool isStateChangingApiPath(std::string_view path) noexcept;

[[nodiscard]] RequestVerdict evaluateRequest(
    const RequestInfo& req,
    int port,
    std::string_view sessionToken);

/// Losowy token (32 znaki hex) ważny do zamknięcia procesu.
[[nodiscard]] std::string generateSessionToken();

} // namespace gitara::platform
