#pragma once

#include "app/platform/AppPaths.h"

#include <cstdint>
#include <filesystem>
#include <string>

namespace gitara::platform {

class SingleInstanceLock {
public:
    SingleInstanceLock() = default;
    ~SingleInstanceLock();

    SingleInstanceLock(const SingleInstanceLock&) = delete;
    SingleInstanceLock& operator=(const SingleInstanceLock&) = delete;

    [[nodiscard]] bool acquire(int retryMs = 0);
    void release() noexcept;

private:
#ifdef _WIN32
    void* mutex_ = nullptr;
#endif
};

struct BrowserLaunchResult {
    bool launched = false;
    bool dedicatedProcess = false;
    std::uintptr_t nativeHandle = 0;
};

struct ClipboardFileResult {
    bool copied = false;
    std::string method;
    std::string error;
};

[[nodiscard]] BrowserLaunchResult launchAppWindow(int port, const AppPaths& paths);
[[nodiscard]] bool isBrowserProcessExited(const BrowserLaunchResult& res) noexcept;
void closeBrowserHandle(BrowserLaunchResult& res) noexcept;
void attachConsoleIfPresent() noexcept;
[[nodiscard]] ClipboardFileResult copyFileToSystemClipboard(const std::filesystem::path& filePath);

} // namespace gitara::platform
