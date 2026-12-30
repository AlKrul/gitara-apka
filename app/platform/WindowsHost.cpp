#include "app/platform/WindowsHost.h"

#ifdef _WIN32

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>

#include <cstdio>
#include <cstring>
#include <cwchar>
#include <filesystem>
#include <ios>
#include <string>
#include <system_error>
#include <vector>

namespace gitara::platform {
namespace {

std::wstring getEnvWide(const wchar_t* name) {
    const DWORD len = ::GetEnvironmentVariableW(name, nullptr, 0);
    if (len == 0) return {};
    std::wstring buf(len, L'\0');
    const DWORD written = ::GetEnvironmentVariableW(name, buf.data(), len);
    if (written == 0 || written >= len) return {};
    buf.resize(written);
    return buf;
}

std::filesystem::path queryAppPathFromRegistry(HKEY rootKey, const wchar_t* subKey) {
    wchar_t buf[1024]{};
    DWORD cbData = sizeof(buf);
    const LSTATUS st = ::RegGetValueW(
        rootKey,
        subKey,
        nullptr,
        RRF_RT_REG_SZ,
        nullptr,
        buf,
        &cbData);
    if (st != ERROR_SUCCESS || cbData < sizeof(wchar_t)) return {};

    std::wstring raw(buf);
    if (raw.size() >= 2 && raw.front() == L'"' && raw.back() == L'"') {
        raw = raw.substr(1, raw.size() - 2);
    }
    if (raw.empty()) return {};
    std::filesystem::path p(raw);
    std::error_code ec;
    return std::filesystem::exists(p, ec) ? p : std::filesystem::path{};
}

std::filesystem::path findChromiumAppBrowser() {
    const std::wstring pf86 = getEnvWide(L"ProgramFiles(x86)");
    const std::wstring pf = getEnvWide(L"ProgramFiles");
    const std::wstring localApp = getEnvWide(L"LOCALAPPDATA");

    const std::vector<std::filesystem::path> edgeCandidates = {
        pf86.empty() ? std::filesystem::path{} : std::filesystem::path(pf86) / L"Microsoft\\Edge\\Application\\msedge.exe",
        pf.empty() ? std::filesystem::path{} : std::filesystem::path(pf) / L"Microsoft\\Edge\\Application\\msedge.exe",
        localApp.empty() ? std::filesystem::path{} : std::filesystem::path(localApp) / L"Microsoft\\Edge\\Application\\msedge.exe",
    };

    std::error_code ec;
    for (const auto& cand : edgeCandidates) {
        if (!cand.empty() && std::filesystem::exists(cand, ec)) return cand;
        ec.clear();
    }
    if (auto reg = queryAppPathFromRegistry(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe"); !reg.empty()) {
        return reg;
    }
    if (auto reg = queryAppPathFromRegistry(HKEY_CURRENT_USER, L"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe"); !reg.empty()) {
        return reg;
    }

    const std::vector<std::filesystem::path> chromeCandidates = {
        pf.empty() ? std::filesystem::path{} : std::filesystem::path(pf) / L"Google\\Chrome\\Application\\chrome.exe",
        pf86.empty() ? std::filesystem::path{} : std::filesystem::path(pf86) / L"Google\\Chrome\\Application\\chrome.exe",
        localApp.empty() ? std::filesystem::path{} : std::filesystem::path(localApp) / L"Google\\Chrome\\Application\\chrome.exe",
    };
    for (const auto& cand : chromeCandidates) {
        if (!cand.empty() && std::filesystem::exists(cand, ec)) return cand;
        ec.clear();
    }
    if (auto reg = queryAppPathFromRegistry(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe"); !reg.empty()) {
        return reg;
    }
    return {};
}

struct FindWindowCtx {
    DWORD targetPid = 0;
    bool allowTitleFallback = false;
    HWND found = nullptr;
};

BOOL CALLBACK enumAppWindowProc(HWND hwnd, LPARAM lParam) {
    auto* ctx = reinterpret_cast<FindWindowCtx*>(lParam);
    if (ctx == nullptr || !::IsWindowVisible(hwnd)) {
        return TRUE;
    }
    if (::GetWindow(hwnd, GW_OWNER) != nullptr) {
        return TRUE;
    }
    const LONG_PTR style = ::GetWindowLongPtrW(hwnd, GWL_STYLE);
    if ((style & WS_CAPTION) != WS_CAPTION || (style & WS_MAXIMIZEBOX) == 0) {
        return TRUE;
    }

    DWORD pid = 0;
    ::GetWindowThreadProcessId(hwnd, &pid);
    if (pid != 0 && pid == ctx->targetPid) {
        ctx->found = hwnd;
        return FALSE;
    }

    if (ctx->allowTitleFallback) {
        wchar_t cls[64]{};
        ::GetClassNameW(hwnd, cls, static_cast<int>(sizeof(cls) / sizeof(cls[0])));
        if (std::wcsncmp(cls, L"Chrome_WidgetWin_", 17) == 0) {
            wchar_t title[128]{};
            const int len = ::GetWindowTextW(hwnd, title, static_cast<int>(sizeof(title) / sizeof(title[0])));
            if (len >= 13 && std::wcsncmp(title, L"Apka Gitarowa", 13) == 0) {
                ctx->found = hwnd;
                return FALSE;
            }
        }
    }
    return TRUE;
}

HICON loadExeIcon(int size) {
    return static_cast<HICON>(::LoadImageW(
        ::GetModuleHandleW(nullptr), MAKEINTRESOURCEW(102), IMAGE_ICON, size, size, LR_DEFAULTCOLOR));
}

void ensureWindowIcon(HWND hwnd, WPARAM kind, HICON icon) {
    if (icon == nullptr) return;
    DWORD_PTR current = 0;
    if (::SendMessageTimeoutW(hwnd, WM_GETICON, kind, 0, SMTO_ABORTIFHUNG, 500, &current) == 0) return;
    if (reinterpret_cast<HICON>(current) == icon) return;
    ::SendMessageTimeoutW(hwnd, WM_SETICON, kind, reinterpret_cast<LPARAM>(icon), SMTO_ABORTIFHUNG, 500, &current);
}

// Edge skaluje faviconę 16x16 do dużej ikony (pasek zadań, Alt+Tab), przez co jest rozmyta.
// Ustawiamy więc ikonę z zasobów .exe i ponawiamy, gdy przeglądarka ją nadpisze.
// Uchwyty ikon należą do tego procesu i muszą istnieć tak długo jak okno.
void keepExeIconOnWindow(HWND hwnd) {
    const UINT dpi = ::GetDpiForWindow(hwnd);
    const int scale = dpi > 0 ? static_cast<int>(dpi) : 96;
    const HICON smallIcon = loadExeIcon(::MulDiv(16, scale, 96));
    const HICON bigIcon = loadExeIcon(::MulDiv(32, scale, 96));
    while (::IsWindow(hwnd)) {
        ensureWindowIcon(hwnd, ICON_SMALL, smallIcon);
        ensureWindowIcon(hwnd, ICON_BIG, bigIcon);
        ::Sleep(1000);
    }
    if (smallIcon != nullptr) ::DestroyIcon(smallIcon);
    if (bigIcon != nullptr) ::DestroyIcon(bigIcon);
}

DWORD WINAPI appWindowThreadProc(LPVOID param) {
    const DWORD targetPid = static_cast<DWORD>(reinterpret_cast<std::uintptr_t>(param));
    HWND targetHwnd = nullptr;
    for (int attempt = 0; attempt < 120; ++attempt) {
        FindWindowCtx ctx{};
        ctx.targetPid = targetPid;
        ctx.allowTitleFallback = (attempt >= 10);
        ::EnumWindows(&enumAppWindowProc, reinterpret_cast<LPARAM>(&ctx));
        if (ctx.found != nullptr) {
            targetHwnd = ctx.found;
            break;
        }
        ::Sleep(50);
    }

    if (targetHwnd != nullptr) {
        if (!::IsZoomed(targetHwnd)) {
            ::ShowWindowAsync(targetHwnd, SW_SHOWMAXIMIZED);
        }
        ::Sleep(250);
        if (::IsWindow(targetHwnd) && !::IsZoomed(targetHwnd)) {
            ::ShowWindowAsync(targetHwnd, SW_SHOWMAXIMIZED);
        }
        keepExeIconOnWindow(targetHwnd);
    }
    return 0;
}

} // namespace

SingleInstanceLock::~SingleInstanceLock() {
    release();
}

bool SingleInstanceLock::acquire(int retryMs) {
    release();
    constexpr wchar_t kMutexName[] = L"Local\\ApkaGitarowa_SingleInstance_v1";
    const ULONGLONG deadline = ::GetTickCount64() + static_cast<ULONGLONG>(retryMs > 0 ? retryMs : 0);

    for (;;) {
        HANDLE h = ::CreateMutexW(nullptr, FALSE, kMutexName);
        if (h == nullptr) {
            return true;
        }
        if (::GetLastError() != ERROR_ALREADY_EXISTS) {
            mutex_ = h;
            return true;
        }
        ::CloseHandle(h);
        if (retryMs <= 0 || ::GetTickCount64() >= deadline) {
            return false;
        }
        ::Sleep(100);
    }
}

void SingleInstanceLock::release() noexcept {
    if (mutex_ != nullptr) {
        ::CloseHandle(static_cast<HANDLE>(mutex_));
        mutex_ = nullptr;
    }
}

BrowserLaunchResult launchAppWindow(int port, const AppPaths& paths) {
    BrowserLaunchResult result{};
    const std::wstring url = L"http://127.0.0.1:" + std::to_wstring(port);
    const std::filesystem::path browserExe = findChromiumAppBrowser();

    if (!browserExe.empty()) {
        std::error_code ec;
        if (!paths.edgeProfileDir.empty()) {
            std::filesystem::create_directories(paths.edgeProfileDir, ec);
            prepareBrowserProfileMaximized(paths.edgeProfileDir);
        }

        std::wstring cmdLine = L"\"" + browserExe.wstring() + L"\" --app=" + url;
        if (!paths.edgeProfileDir.empty()) {
            cmdLine += L" --user-data-dir=\"" + paths.edgeProfileDir.wstring() + L"\"";
        }
        cmdLine += L" --no-first-run --no-default-browser-check --start-maximized";

        std::vector<wchar_t> cmdBuf(cmdLine.begin(), cmdLine.end());
        cmdBuf.push_back(L'\0');

        STARTUPINFOW si{};
        si.cb = sizeof(si);
        si.dwFlags = STARTF_USESHOWWINDOW;
        si.wShowWindow = SW_SHOWMAXIMIZED;
        PROCESS_INFORMATION pi{};
        if (::CreateProcessW(
                browserExe.c_str(),
                cmdBuf.data(),
                nullptr,
                nullptr,
                FALSE,
                0,
                nullptr,
                nullptr,
                &si,
                &pi)) {
            ::CloseHandle(pi.hThread);
            HANDLE hMaxThread = ::CreateThread(
                nullptr,
                0,
                &appWindowThreadProc,
                reinterpret_cast<LPVOID>(static_cast<std::uintptr_t>(pi.dwProcessId)),
                0,
                nullptr);
            if (hMaxThread != nullptr) {
                ::CloseHandle(hMaxThread);
            }
            result.launched = true;
            result.dedicatedProcess = true;
            result.nativeHandle = reinterpret_cast<std::uintptr_t>(pi.hProcess);
            return result;
        }
    }

    const HINSTANCE execRes = ::ShellExecuteW(
        nullptr, L"open", url.c_str(), nullptr, nullptr, SW_SHOWMAXIMIZED);
    if (reinterpret_cast<std::uintptr_t>(execRes) > 32) {
        result.launched = true;
        result.dedicatedProcess = false;
    }
    return result;
}

bool isBrowserProcessExited(const BrowserLaunchResult& res) noexcept {
    if (!res.dedicatedProcess || res.nativeHandle == 0) {
        return false;
    }
    HANDLE h = reinterpret_cast<HANDLE>(res.nativeHandle);
    return ::WaitForSingleObject(h, 0) == WAIT_OBJECT_0;
}

void closeBrowserHandle(BrowserLaunchResult& res) noexcept {
    if (res.nativeHandle != 0) {
        ::CloseHandle(reinterpret_cast<HANDLE>(res.nativeHandle));
        res.nativeHandle = 0;
    }
    res.dedicatedProcess = false;
}

void attachConsoleIfPresent() noexcept {
    if (::AttachConsole(ATTACH_PARENT_PROCESS)) {
        FILE* fOut = nullptr;
        FILE* fErr = nullptr;
        ::freopen_s(&fOut, "CONOUT$", "w", stdout);
        ::freopen_s(&fErr, "CONOUT$", "w", stderr);
        std::ios::sync_with_stdio();
    }
}

ClipboardFileResult copyFileToSystemClipboard(const std::filesystem::path& filePath) {
    ClipboardFileResult result{};
    std::error_code ec;
    if (filePath.empty() || !std::filesystem::exists(filePath, ec)) {
        result.method = "win32_hdrop";
        result.error = "Plik nie istnieje";
        return result;
    }

    const std::filesystem::path absPath = std::filesystem::absolute(filePath, ec);
    std::filesystem::path normPath = (ec ? filePath : absPath);
    normPath.make_preferred();
    const std::wstring widePath = normPath.wstring();
    if (widePath.empty()) {
        result.method = "win32_hdrop";
        result.error = "Pusta sciezka pliku";
        return result;
    }

    // CF_HDROP wymaga podwójnego zera kończącego listę ścieżek UTF-16.
    const std::size_t pathBytes = (widePath.size() + 2) * sizeof(wchar_t);
    const std::size_t totalBytes = sizeof(DROPFILES) + pathBytes;
    HGLOBAL hDrop = ::GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, totalBytes);
    if (hDrop == nullptr) {
        result.method = "win32_hdrop";
        result.error = "Blad alokacji pamieci schowka";
        return result;
    }

    void* mem = ::GlobalLock(hDrop);
    if (mem == nullptr) {
        ::GlobalFree(hDrop);
        result.method = "win32_hdrop";
        result.error = "Blad blokowania pamieci schowka";
        return result;
    }
    DROPFILES df{};
    df.pFiles = static_cast<DWORD>(sizeof(DROPFILES));
    df.fWide = TRUE;
    std::memcpy(mem, &df, sizeof(DROPFILES));
    std::memcpy(static_cast<unsigned char*>(mem) + sizeof(DROPFILES),
                widePath.c_str(),
                (widePath.size() + 1) * sizeof(wchar_t));
    ::GlobalUnlock(hDrop);

    bool opened = false;
    for (int attempt = 0; attempt < 8; ++attempt) {
        if (::OpenClipboard(nullptr)) {
            opened = true;
            break;
        }
        ::Sleep(15);
    }
    if (!opened) {
        ::GlobalFree(hDrop);
        result.method = "win32_hdrop";
        result.error = "Schowek jest zajety przez inny proces";
        return result;
    }

    if (!::EmptyClipboard()) {
        ::CloseClipboard();
        ::GlobalFree(hDrop);
        result.method = "win32_hdrop";
        result.error = "Nie udalo sie wyczyscic schowka";
        return result;
    }

    if (::SetClipboardData(CF_HDROP, hDrop) == nullptr) {
        ::CloseClipboard();
        ::GlobalFree(hDrop);
        result.method = "win32_hdrop";
        result.error = "Nie udalo sie zapisac pliku do schowka";
        return result;
    }

    // Opcjonalnie oznacz operację jako kopiowanie (DROPEFFECT_COPY = 1).
    const UINT dropEffectFmt = ::RegisterClipboardFormatW(L"Preferred DropEffect");
    if (dropEffectFmt != 0) {
        HGLOBAL hEff = ::GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, sizeof(DWORD));
        if (hEff != nullptr) {
            void* effPtr = ::GlobalLock(hEff);
            if (effPtr != nullptr) {
                constexpr DWORD kDropEffectCopy = 1;
                std::memcpy(effPtr, &kDropEffectCopy, sizeof(DWORD));
                ::GlobalUnlock(hEff);
                if (::SetClipboardData(dropEffectFmt, hEff) == nullptr) {
                    ::GlobalFree(hEff);
                }
            } else {
                ::GlobalFree(hEff);
            }
        }
    }

    ::CloseClipboard();
    result.copied = true;
    result.method = "win32_hdrop";
    return result;
}

} // namespace gitara::platform

#else

#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <string>
#include <system_error>

namespace gitara::platform {
namespace {

std::string percentEncodeFilePathUri(const std::string& absPath) {
    static constexpr char kHex[] = "0123456789ABCDEF";
    std::string out = "file://";
    out.reserve(absPath.size() + 16);
    for (unsigned char c : absPath) {
        const bool safe =
            (c >= 'a' && c <= 'z') ||
            (c >= 'A' && c <= 'Z') ||
            (c >= '0' && c <= '9') ||
            c == '/' || c == '-' || c == '_' || c == '.' || c == '~';
        if (safe) {
            out.push_back(static_cast<char>(c));
        } else {
            out.push_back('%');
            out.push_back(kHex[(c >> 4) & 0x0f]);
            out.push_back(kHex[c & 0x0f]);
        }
    }
    out += "\r\n";
    return out;
}

std::string shellSingleQuote(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 2);
    out.push_back('\'');
    for (char c : s) {
        if (c == '\'') {
            out += "'\\''";
        } else {
            out.push_back(c);
        }
    }
    out.push_back('\'');
    return out;
}

} // namespace

SingleInstanceLock::~SingleInstanceLock() = default;

bool SingleInstanceLock::acquire(int retryMs) {
    (void)retryMs;
    return true;
}

void SingleInstanceLock::release() noexcept {}

BrowserLaunchResult launchAppWindow(int port, const AppPaths& paths) {
    if (!paths.edgeProfileDir.empty()) {
        std::error_code ec;
        std::filesystem::create_directories(paths.edgeProfileDir, ec);
        prepareBrowserProfileMaximized(paths.edgeProfileDir);
    }

    const std::string url = "http://127.0.0.1:" + std::to_string(port);
    const std::string profileArg = paths.edgeProfileDir.empty()
        ? std::string{}
        : (" --user-data-dir=" + shellSingleQuote(paths.edgeProfileDir.string()));
    const std::string appFlags =
        " --app=" + url + " --no-first-run --no-default-browser-check --start-maximized";
    const std::string linuxFlags =
        " --app=" + url + profileArg + " --no-first-run --no-default-browser-check --start-maximized";

    const std::string wslEdge86 = "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
    const std::string wslEdge64 = "/mnt/c/Program Files/Microsoft/Edge/Application/msedge.exe";

    const std::string cmd =
        "( if [ -x " + shellSingleQuote(wslEdge86) + " ]; then " +
        shellSingleQuote(wslEdge86) + appFlags + " >/dev/null 2>&1; " +
        "elif [ -x " + shellSingleQuote(wslEdge64) + " ]; then " +
        shellSingleQuote(wslEdge64) + appFlags + " >/dev/null 2>&1; " +
        "elif command -v cmd.exe >/dev/null 2>&1; then " +
        "cmd.exe /c start \"\" /max " + url + " >/dev/null 2>&1; " +
        "elif command -v google-chrome >/dev/null 2>&1; then " +
        "google-chrome" + linuxFlags + " >/dev/null 2>&1; " +
        "elif command -v chromium >/dev/null 2>&1; then " +
        "chromium" + linuxFlags + " >/dev/null 2>&1; " +
        "elif command -v chromium-browser >/dev/null 2>&1; then " +
        "chromium-browser" + linuxFlags + " >/dev/null 2>&1; " +
        "elif command -v microsoft-edge >/dev/null 2>&1; then " +
        "microsoft-edge" + linuxFlags + " >/dev/null 2>&1; " +
        "else " +
        "xdg-open " + url + " >/dev/null 2>&1; " +
        "fi ) &";
    const int rc = std::system(cmd.c_str());
    (void)rc;
    return BrowserLaunchResult{true, false, 0};
}

bool isBrowserProcessExited(const BrowserLaunchResult& res) noexcept {
    (void)res;
    return false;
}

void closeBrowserHandle(BrowserLaunchResult& res) noexcept {
    res.nativeHandle = 0;
    res.dedicatedProcess = false;
}

void attachConsoleIfPresent() noexcept {}

ClipboardFileResult copyFileToSystemClipboard(const std::filesystem::path& filePath) {
    ClipboardFileResult result{};
    const char* wayland = std::getenv("WAYLAND_DISPLAY");
    const char* x11 = std::getenv("DISPLAY");
    const bool hasWayland = (wayland != nullptr && wayland[0] != '\0');
    const bool hasX11 = (x11 != nullptr && x11[0] != '\0');
    if (!hasWayland && !hasX11) {
        result.method = "none";
        result.error = "Brak sesji graficznej";
        return result;
    }

    std::error_code ec;
    if (filePath.empty() || !std::filesystem::exists(filePath, ec)) {
        result.method = "none";
        result.error = "Plik nie istnieje";
        return result;
    }

    const std::filesystem::path absPath = std::filesystem::absolute(filePath, ec);
    const std::string uriPayload = percentEncodeFilePathUri((ec ? filePath : absPath).string());
    const std::filesystem::path uriFile = filePath.parent_path() / ".clip_uri_list.tmp";
    {
        std::ofstream ofs(uriFile, std::ios::binary | std::ios::trunc);
        if (!ofs.is_open()) {
            result.method = "none";
            result.error = "Nie udalo sie przygotowac listy URI";
            return result;
        }
        ofs.write(uriPayload.data(), static_cast<std::streamsize>(uriPayload.size()));
    }

    const std::string qUri = shellSingleQuote(uriFile.string());
    if (hasWayland) {
        const std::string cmd =
            "command -v wl-copy >/dev/null 2>&1 && wl-copy --type text/uri-list < " + qUri + " >/dev/null 2>&1";
        if (std::system(cmd.c_str()) == 0) {
            std::filesystem::remove(uriFile, ec);
            result.copied = true;
            result.method = "wl-copy";
            return result;
        }
    }
    if (hasX11) {
        const std::string cmd =
            "command -v xclip >/dev/null 2>&1 && xclip -selection clipboard -t text/uri-list -i < " + qUri + " >/dev/null 2>&1";
        if (std::system(cmd.c_str()) == 0) {
            std::filesystem::remove(uriFile, ec);
            result.copied = true;
            result.method = "xclip";
            return result;
        }
    }

    std::filesystem::remove(uriFile, ec);
    result.method = "none";
    result.error = "Brak wl-copy/xclip";
    return result;
}

} // namespace gitara::platform

#endif
