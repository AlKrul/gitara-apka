#pragma once

#include <filesystem>
#include <string>
#include <string_view>
#include <vector>

namespace gitara::platform {

struct AiConfig {
    std::string provider = "google_ai_studio"; // "google_ai_studio" | "deepseek" | "openai_compat"
    std::string baseUrl = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    std::string model = "gemini-2.5-flash";
    std::string apiKey;
    bool allowCustomHost = false;
};

struct AiHttpResult {
    bool ok = false;
    int httpStatus = 0;
    std::string body;
    std::string error;
};

bool isAllowedAiEndpointUrl(std::string_view url, bool allowCustomHost);
std::string maskApiKey(std::string_view key);
std::string describeAiHttpErrorPl(int httpStatus, std::string_view rawError);
std::string jsonEscapeAi(std::string_view s);
bool extractJsonTopLevelFieldRaw(std::string_view json, std::string_view key, std::string_view& outValue);
bool extractJsonStringField(std::string_view json, std::string_view key, std::string& out);
bool extractJsonBoolField(std::string_view json, std::string_view key, bool& out);
bool isValidJsonObjectOrArray(std::string_view text);
bool isReasoningModelName(std::string_view model);
std::string deriveAiModelsEndpointUrl(std::string_view chatCompletionsUrl);
std::vector<std::string> extractChatModelIdsFromApiResponse(std::string_view jsonBody);

AiConfig loadAiConfig(const std::filesystem::path& dataDir);
bool saveAiConfig(const std::filesystem::path& dataDir, const AiConfig& cfg);
std::string buildAiConfigPublicJson(const AiConfig& cfg);

AiHttpResult getJsonHttps(
    std::string_view url,
    std::string_view bearerToken,
    int timeoutMs = 20000);

AiHttpResult postJsonHttps(
    std::string_view url,
    std::string_view bearerToken,
    std::string_view utf8JsonBody,
    int timeoutMs = 60000);

} // namespace gitara::platform
