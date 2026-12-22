#pragma once

#include <cstdint>
#include <filesystem>
#include <string>
#include <string_view>
#include <vector>

namespace gitara::platform {

struct AutoUpdateOptions {
    std::string currentCommit;
    std::uint64_t currentBuild = 0;
    std::uint64_t failedBuild = 0;
    std::string repo;
    std::string tag;
    bool forceCheck = false;
    std::vector<std::string> forwardArgs;
};

enum class AutoUpdateResult {
    ContinueLaunch,
    UpdatedAndRelaunchReady
};

struct AutoUpdateOutcome {
    AutoUpdateResult result = AutoUpdateResult::ContinueLaunch;
    std::filesystem::path relaunchExePath;
    std::uint64_t installedBuild = 0;
};

/// Argument przekazywany nowej wersji: nazwa zdarzenia, którym potwierdza udany start.
inline constexpr std::string_view kConfirmEventArg = "--update-confirm-event=";
/// Kod wyjścia nowej wersji, gdy inna instancja już działa (to nie jest awaria).
inline constexpr int kExitOtherInstanceRunning = 3;

enum class UpdatedAppStatus {
    Confirmed,
    Inconclusive,
    Failed
};

/// Usuwa niedokończone pobieranie (.new). Kopii .old nie rusza.
void removePartialDownload(const std::filesystem::path& exePath);
/// Usuwa kopię .old; wołane dopiero po udanym starcie. Zwraca true, gdy kopii już nie ma.
bool removePreviousVersion(const std::filesystem::path& exePath);
/// Przywraca kopię .old na miejsce wadliwej nowej wersji.
[[nodiscard]] bool restorePreviousVersion(const std::filesystem::path& exePath);
[[nodiscard]] AutoUpdateOutcome runPreLaunchAutoUpdate(const AutoUpdateOptions& opts);

/// Uruchamia nową wersję i czeka, aż potwierdzi start albo się zakończy.
[[nodiscard]] UpdatedAppStatus runUpdatedAppUntilConfirmed(
    const std::filesystem::path& exePath,
    const std::vector<std::string>& forwardArgs);
/// Wywoływane przez nową wersję po udanym starcie.
void confirmUpdatedApp(std::string_view eventName);

} // namespace gitara::platform
