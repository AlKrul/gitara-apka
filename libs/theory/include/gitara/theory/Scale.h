#pragma once

#include "gitara/theory/Interval.h"
#include "gitara/theory/Note.h"
#include <array>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace gitara::theory {

/// Definicja skali muzycznej w oparciu o listę interwałów od toniki.
struct ScaleDefinition {
    std::string id;                  ///< Unikalny identyfikator (np. "major", "dorian", "lydian_dominant")
    std::string polishName;          ///< Nazwa wyświetlana w polskim UI (np. "Durowa", "Lidyjska dominantowa")
    std::string category;            ///< Kategoria (np. "Podstawowe", "Modalne", "Pentatoniki i Blues", "Jazzowe", "Symetryczne", "Egzotyczne")
    std::vector<Interval> intervals; ///< Interwały od prymy (włącznie z P1)
    std::string source;              ///< Źródło teoretyczne (np. "tonal / Levine")
};

/// Skala osadzona od konkretnej toniki (np. C Durowa, G♯ Harmoniczna molowa).
struct Scale {
    Note root{};
    const ScaleDefinition* definition{nullptr};

    /// Zwraca wszystkie dźwięki skali z poprawną pisownią enharmoniczną (lub wg wybranego AccidentalMode).
    [[nodiscard]] std::vector<Note> notes(AccidentalMode mode = AccidentalMode::Auto) const;

    /// Sprawdza, czy dana klasa wysokości (0..11) należy do skali.
    [[nodiscard]] bool containsPitchClass(int pitchClass) const noexcept;

    /// Zwraca interwał skali dla danej klasy wysokości (lub std::nullopt jeśli dźwięk spoza skali).
    [[nodiscard]] std::optional<Interval> intervalForPitchClass(int pitchClass) const noexcept;

    /// Formatuje pełną nazwę skali w konwencji „C Durowa”, „F♯ Molowa naturalna”.
    [[nodiscard]] std::string fullName(bool useUnicode = true) const;
};

/// Zwraca pełny katalog zdefiniowanych skal.
[[nodiscard]] const std::vector<ScaleDefinition>& allScaleDefinitions();

/// Wyszukuje definicję skali po identyfikatorze (np. "major", "natural_minor", "mixolydian").
[[nodiscard]] const ScaleDefinition* findScaleDefinition(std::string_view id) noexcept;

/// Zapytanie do silnika wykrywania skali na żywo.
struct ScaleDetectionQuery {
    std::array<bool, 12> present{};
    std::array<double, 12> weights{};
    std::string mode{"all"};   ///< "all" | "major" | "minor" | "pentatonic" | "modal"
    int rootFilter{-1};        ///< -1 lub 0..11
    int rootHint{-1};          ///< -1 lub 0..11
    int firstPc{-1};           ///< Pierwsza zagrana nuta frazy (-1 jeśli brak)
    int lastPc{-1};            ///< Ostatnia zagrana nuta frazy (-1 jeśli brak)
    int bassPc{-1};            ///< Najniższy grany dźwięk / bas (-1 jeśli brak)
    int maxOutside{1};         ///< Maks. liczba obcych nut (np. nuta przejściowa / błąd mikrofonu)
    AccidentalMode accMode{AccidentalMode::Auto};
};

/// Pojedynczy wynik dopasowania skali.
struct ScaleDetectionMatch {
    int rootPc{0};
    const ScaleDefinition* definition{nullptr};
    int categoryRank{0};
    int scaleSize{0};
    int matchedCount{0};
    int extra{0};
    int outside{0};
    int matchPct{0};
    int confidencePct{0};
    int score{0};
    bool tonicMatch{false};
    std::vector<int> missingPcs;
    std::vector<std::string> missingNotes;
    std::vector<int> outsidePcs;
    std::vector<std::string> outsideNotes;
    std::vector<int> scalePcs;
    std::vector<std::string> scaleNotes;
    std::vector<std::string> tonicReasons;
};

/// Pogrupowany wynik wykrywania skali.
struct ScaleDetectionResult {
    std::vector<ScaleDetectionMatch> exact;
    std::vector<ScaleDetectionMatch> withAdded;
    std::vector<ScaleDetectionMatch> near;
    int topTonicPc{-1};
    bool hasWeightedHints{false};
};

/// Wykrywa i rankuje skale na podstawie zbioru dźwięków, wag oraz wskazówek toniki.
[[nodiscard]] ScaleDetectionResult detectScales(const ScaleDetectionQuery& query);

} // namespace gitara::theory
