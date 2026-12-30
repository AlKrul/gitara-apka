#include "gitara/theory/Scale.h"
#include <algorithm>
#include <cmath>

namespace gitara::theory {

std::vector<Note> Scale::notes(AccidentalMode mode) const {
    std::vector<Note> result;
    if (!definition) {
        return result;
    }
    result.reserve(definition->intervals.size());
    for (const auto& iv : definition->intervals) {
        Note spelled = iv.applyTo(root);
        result.push_back(spelled.withAccidentalMode(mode));
    }
    return result;
}

bool Scale::containsPitchClass(int pitchClass) const noexcept {
    return intervalForPitchClass(pitchClass).has_value();
}

std::optional<Interval> Scale::intervalForPitchClass(int pitchClass) const noexcept {
    if (!definition) {
        return std::nullopt;
    }
    int pc = pitchClass % 12;
    if (pc < 0) pc += 12;
    int rootPc = root.pitchClass();

    for (const auto& iv : definition->intervals) {
        int notePc = (rootPc + iv.semitones) % 12;
        if (notePc == pc) {
            return iv;
        }
    }
    return std::nullopt;
}

std::string Scale::fullName(bool useUnicode) const {
    if (!definition) {
        return root.toString(useUnicode);
    }
    return root.toString(useUnicode) + " " + definition->polishName;
}

const std::vector<ScaleDefinition>& allScaleDefinitions() {
    using namespace intervals;
    static const std::vector<ScaleDefinition> defs = {
        // Podstawowe
        {"major", "Durowa", "Podstawowe",
         {P1, M2, M3, P4, P5, M6, M7}, "tonal / Wesołowski"},
        {"natural_minor", "Molowa naturalna (Eolska)", "Podstawowe",
         {P1, M2, m3, P4, P5, m6, m7}, "tonal / Wesołowski"},
        {"harmonic_minor", "Molowa harmoniczna", "Podstawowe",
         {P1, M2, m3, P4, P5, m6, M7}, "tonal / Wesołowski"},
        {"melodic_minor", "Molowa melodyczna (jazzowa)", "Podstawowe",
         {P1, M2, m3, P4, P5, M6, M7}, "tonal / Levine"},

        // Modalne
        {"ionian", "Jońska", "Modalne",
         {P1, M2, M3, P4, P5, M6, M7}, "tonal / Levine"},
        {"dorian", "Dorycka", "Modalne",
         {P1, M2, m3, P4, P5, M6, m7}, "tonal / Levine"},
        {"phrygian", "Frygijska", "Modalne",
         {P1, m2, m3, P4, P5, m6, m7}, "tonal / Levine"},
        {"lydian", "Lidyjska", "Modalne",
         {P1, M2, M3, A4, P5, M6, M7}, "tonal / Levine"},
        {"mixolydian", "Miksolidyjska", "Modalne",
         {P1, M2, M3, P4, P5, M6, m7}, "tonal / Levine"},
        {"aeolian", "Eolska", "Modalne",
         {P1, M2, m3, P4, P5, m6, m7}, "tonal / Levine"},
        {"locrian", "Lokrycka", "Modalne",
         {P1, m2, m3, P4, d5, m6, m7}, "tonal / Levine"},

        // Pentatoniki i Blues
        {"major_pentatonic", "Pentatonika durowa", "Pentatoniki i Blues",
         {P1, M2, M3, P5, M6}, "tonal"},
        {"minor_pentatonic", "Pentatonika molowa", "Pentatoniki i Blues",
         {P1, m3, P4, P5, m7}, "tonal"},
        {"blues", "Bluesowa", "Pentatoniki i Blues",
         {P1, m3, P4, d5, P5, m7}, "tonal"},
        {"major_blues", "Bluesowa durowa", "Pentatoniki i Blues",
         {P1, M2, m3, M3, P5, M6}, "tonal"},

        // Jazzowe / Modi molowej melodycznej i harmonicznej
        {"lydian_dominant", "Lidyjska dominantowa", "Jazzowe",
         {P1, M2, M3, A4, P5, M6, m7}, "Levine / Nettles-Graf"},
        {"lydian_sharp2", "Lidyjska ♯2", "Jazzowe",
         {P1, A2, M3, A4, P5, M6, M7}, "Levine / Nettles-Graf"},
        {"mixolydian_b6", "Miksolidyjska ♭6", "Jazzowe",
         {P1, M2, M3, P4, P5, m6, m7}, "Levine"},
        {"phrygian_dominant", "Frygijska dominantowa", "Jazzowe",
         {P1, m2, M3, P4, P5, m6, m7}, "Levine / Nettles-Graf"},
        {"altered", "Alterowana (Superlokrycka)", "Jazzowe",
         {P1, m2, A2, M3, d5, m6, m7}, "Levine"},
        {"locrian_nat2", "Lokrycka ♮2", "Jazzowe",
         {P1, M2, m3, P4, d5, m6, m7}, "Levine"},
        {"bebop_dominant", "Bebop dominantowa", "Jazzowe",
         {P1, M2, M3, P4, P5, M6, m7, M7}, "Levine"},

        // Symetryczne
        {"whole_tone", "Całotonowa", "Symetryczne",
         {P1, M2, M3, A4, A5, m7}, "tonal / Levine"},
        {"diminished_half_whole", "Zmniejszona (pół-cała)", "Symetryczne",
         {P1, m2, m3, M3, A4, P5, M6, m7}, "Levine"},
        {"diminished_whole_half", "Zmniejszona (cała-pół)", "Symetryczne",
         {P1, M2, m3, P4, d5, m6, M6, M7}, "Levine"},
        {"augmented", "Zwiększona", "Symetryczne",
         {P1, A2, M3, P5, A5, M7}, "tonal / Levine"},
        {"messiaen_3", "Tryb Messiaena 3", "Symetryczne",
         {P1, M2, m3, M3, A4, P5, m6, m7, M7}, "Ian Ring"},
        {"chromatic", "Chromatyczna", "Symetryczne",
         {P1, m2, M2, m3, M3, P4, A4, P5, m6, M6, m7, M7}, "tonal"},

        // Egzotyczne
        {"hungarian_minor", "Węgierska molowa", "Egzotyczne",
         {P1, M2, m3, A4, P5, m6, M7}, "Ian Ring / tonal"},
        {"double_harmonic", "Podwójnie harmoniczna (Bizantyjska)", "Egzotyczne",
         {P1, m2, M3, P4, P5, m6, M7}, "Ian Ring / tonal"},
        {"hirajoshi", "Hirajoshi (japońska)", "Egzotyczne",
         {P1, M2, m3, P5, m6}, "Ian Ring / tonal"},
        {"in_sen", "In Sen (japońska)", "Egzotyczne",
         {P1, m2, P4, P5, m7}, "Ian Ring / tonal"}
    };
    return defs;
}

const ScaleDefinition* findScaleDefinition(std::string_view id) noexcept {
    for (const auto& def : allScaleDefinitions()) {
        if (def.id == id) {
            return &def;
        }
    }
    return nullptr;
}

ScaleDetectionResult detectScales(const ScaleDetectionQuery& query) {
    ScaleDetectionResult result;

    int pcCount = 0;
    double totalWeight = 0.0;
    double minW = 1e30;
    double maxW = 0.0;
    std::array<double, 12> effWeights{};
    int strongestPc = -1;

    for (int pc = 0; pc < 12; ++pc) {
        if (!query.present[pc]) continue;
        ++pcCount;
        const double w = (std::isfinite(query.weights[pc]) && query.weights[pc] > 0.0)
            ? std::min(query.weights[pc], 1000000.0)
            : 1.0;
        effWeights[pc] = w;
        totalWeight += w;
        if (w < minW) minW = w;
        if (w > maxW) {
            maxW = w;
            strongestPc = pc;
        }
    }
    if (pcCount == 0 || totalWeight <= 0.0) {
        return result;
    }

    const bool hasWeightSpread = (pcCount >= 2 && maxW > minW * 1.15);
    const bool hasExplicitAnchor =
        (query.firstPc >= 0 && query.firstPc < 12) ||
        (query.lastPc >= 0 && query.lastPc < 12) ||
        (query.bassPc >= 0 && query.bassPc < 12) ||
        (query.rootHint >= 0 && query.rootHint < 12);
    result.hasWeightedHints = hasWeightSpread || hasExplicitAnchor;

    auto categoryRank = [](std::string_view cat) -> int {
        if (cat == "Podstawowe") return 0;
        if (cat == "Modalne") return 1;
        if (cat == "Pentatoniki i Blues") return 2;
        if (cat == "Jazzowe") return 3;
        if (cat == "Symetryczne") return 4;
        return 5; // Egzotyczne
    };

    const int maxOutside = std::clamp(query.maxOutside, 0, 2);

    std::vector<ScaleDetectionMatch> subsetCandidates;
    std::vector<ScaleDetectionMatch> nearCandidates;

    for (const auto& def : allScaleDefinitions()) {
        // Pomijamy duplikaty aliasowe Jońska/Eolska (mamy major i natural_minor).
        if (def.id == "ionian" || def.id == "aeolian") continue;
        // Chromatyczną pokazujemy dopiero przy >= 11 dźwiękach.
        if (def.id == "chromatic" && pcCount < 11) continue;

        bool hasM3 = false;
        bool hasm3 = false;
        for (const auto& iv : def.intervals) {
            if (iv.semitones == 4) hasM3 = true;
            if (iv.semitones == 3) hasm3 = true;
        }
        if (query.mode == "major" && (!hasM3 || hasm3)) continue;
        if (query.mode == "minor" && (!hasm3 || hasM3)) continue;
        if (query.mode == "pentatonic" && def.category != "Pentatoniki i Blues") continue;
        if (query.mode == "modal" && def.category != "Modalne" && def.id != "major" && def.id != "natural_minor") continue;

        const int catRank = categoryRank(def.category);

        for (int root = 0; root < 12; ++root) {
            if (query.rootFilter >= 0 && query.rootFilter < 12 && root != query.rootFilter) continue;

            const Scale sc{Note::fromPitchClass(root, query.accMode), &def};
            std::array<bool, 12> inScale{};
            std::vector<int> scalePcs;
            std::vector<std::string> scaleNotes;
            std::vector<int> missingPcs;
            std::vector<std::string> missingNotes;
            int uniqueSize = 0;

            for (const auto& sn : sc.notes(query.accMode)) {
                const int spc = sn.pitchClass();
                if (inScale[spc]) continue;
                inScale[spc] = true;
                ++uniqueSize;
                scalePcs.push_back(spc);
                scaleNotes.push_back(sn.toString(false));
                if (!query.present[spc]) {
                    missingPcs.push_back(spc);
                    missingNotes.push_back(sn.toString(false));
                }
            }

            int matchedCount = 0;
            int outsideCount = 0;
            double matchedWeight = 0.0;
            std::vector<int> outsidePcs;
            std::vector<std::string> outsideNotes;

            for (int pc = 0; pc < 12; ++pc) {
                if (!query.present[pc]) continue;
                if (inScale[pc]) {
                    ++matchedCount;
                    matchedWeight += effWeights[pc];
                } else {
                    ++outsideCount;
                    outsidePcs.push_back(pc);
                    outsideNotes.push_back(Note::fromPitchClass(pc, query.accMode).toString(false));
                }
            }

            if (outsideCount > maxOutside) continue;
            if (outsideCount > 0) {
                // Tolerujemy obce nuty (przejściowe/artefakty) dopiero przy sensownej frazie (>= 4 nuty)
                // i nie w skali chromatycznej.
                if (pcCount < 4 || def.id == "chromatic") continue;
            }

            const int extra = static_cast<int>(missingPcs.size());
            const double weightCov = std::clamp(matchedWeight / totalWeight, 0.0, 1.0);
            const int matchPct = static_cast<int>(std::lround(weightCov * 100.0));

            // Punktacja toniki — łączy realne wskazówki z gry gitarzysty i stabilność interwałową.
            int tonicScore = 0;
            std::vector<std::string> tonicReasons;
            if (query.lastPc >= 0 && query.lastPc == root) {
                tonicScore += 28;
                tonicReasons.emplace_back("finał");
            }
            if (query.bassPc >= 0 && query.bassPc == root) {
                tonicScore += 26;
                tonicReasons.emplace_back("bas");
            }
            if (query.firstPc >= 0 && query.firstPc == root) {
                tonicScore += 20;
                tonicReasons.emplace_back("start");
            }
            if (query.rootHint >= 0 && query.rootHint == root &&
                query.rootHint != query.firstPc && query.rootHint != query.lastPc && query.rootHint != query.bassPc) {
                tonicScore += 12;
            }
            if (hasWeightSpread && query.present[root]) {
                const double rootShare = effWeights[root] / totalWeight;
                tonicScore += static_cast<int>(std::lround(std::min(1.0, rootShare * 3.0) * 24.0));
                if (root == strongestPc) {
                    tonicReasons.emplace_back("najczęstsza");
                }
            }
            if (query.present[(root + 7) % 12]) {
                tonicScore += 12;
            }
            const bool hasThirdPresent = query.present[(root + 3) % 12] || query.present[(root + 4) % 12];
            if (hasThirdPresent) {
                tonicScore += 8;
            }
            if (query.present[root] && hasThirdPresent && query.present[(root + 7) % 12]) {
                tonicScore += 10;
            }

            const bool tonicMatch = !tonicReasons.empty() || (query.rootHint >= 0 && query.rootHint == root);
            const double scaleCompleteness = (uniqueSize > 0) ? (static_cast<double>(matchedCount) / uniqueSize) : 0.0;

            int score = 0;
            if (outsideCount == 0 && extra == 0) {
                score = 1000 + tonicScore * 3 - catRank * 14 + (uniqueSize >= 5 ? 10 : 0);
            } else if (outsideCount == 0) {
                score = 720 - extra * 68 + tonicScore * 2 - catRank * 12;
            } else {
                score = 620 - outsideCount * 165 - extra * 45 + static_cast<int>(std::lround(weightCov * 120.0)) + tonicScore * 2 - catRank * 10;
            }

            double conf = 0.0;
            if (outsideCount == 0 && extra == 0) {
                const double sizeBoost = (uniqueSize >= 7) ? 94.0 : ((uniqueSize == 6) ? 92.0 : 90.0);
                conf = sizeBoost + (tonicMatch ? 4.0 : -4.0) - std::min(4.0, catRank * 0.8);
                if (pcCount <= 4) conf -= 8.0;
            } else if (outsideCount == 0) {
                conf = 48.0 + scaleCompleteness * 42.0 + (tonicMatch ? 7.0 : 0.0) - catRank * 1.4 - extra * 3.0;
            } else {
                conf = weightCov * 78.0 + scaleCompleteness * 18.0 + (tonicMatch ? 6.0 : -3.0) - outsideCount * 12.0 - extra * 4.5 - catRank * 1.2;
            }
            const int confidencePct = std::clamp(static_cast<int>(std::lround(conf)), 5, 99);

            ScaleDetectionMatch m;
            m.rootPc = root;
            m.definition = &def;
            m.categoryRank = catRank;
            m.scaleSize = uniqueSize;
            m.matchedCount = matchedCount;
            m.extra = extra;
            m.outside = outsideCount;
            m.matchPct = matchPct;
            m.confidencePct = confidencePct;
            m.score = score;
            m.tonicMatch = tonicMatch;
            m.missingPcs = std::move(missingPcs);
            m.missingNotes = std::move(missingNotes);
            m.outsidePcs = std::move(outsidePcs);
            m.outsideNotes = std::move(outsideNotes);
            m.scalePcs = std::move(scalePcs);
            m.scaleNotes = std::move(scaleNotes);
            m.tonicReasons = std::move(tonicReasons);

            if (outsideCount == 0) {
                subsetCandidates.push_back(std::move(m));
            } else {
                nearCandidates.push_back(std::move(m));
            }
        }
    }

    int countExact = 0;
    int countPlusOne = 0;
    for (const auto& m : subsetCandidates) {
        if (m.extra == 0) ++countExact;
        else if (m.extra == 1) ++countPlusOne;
    }

    for (auto& m : subsetCandidates) {
        if (m.extra == 0) {
            result.exact.push_back(std::move(m));
            continue;
        }
        if (pcCount >= 6) {
            if (m.extra == 1 || (countExact == 0 && countPlusOne == 0 && m.extra == 2)) {
                result.withAdded.push_back(std::move(m));
            }
        } else if (pcCount == 5) {
            if (m.extra <= 2) {
                result.withAdded.push_back(std::move(m));
            }
        } else {
            const int maxAdd = std::max(2, 7 - pcCount);
            if (m.extra <= maxAdd && m.scaleSize <= 7) {
                result.withAdded.push_back(std::move(m));
            }
        }
    }

    for (auto& m : nearCandidates) {
        if (pcCount >= 7) {
            if (m.extra <= 2) {
                result.near.push_back(std::move(m));
            }
        } else if (pcCount >= 5) {
            if (m.extra <= 2 && m.scaleSize <= 8) {
                result.near.push_back(std::move(m));
            }
        } else {
            if (m.extra <= 3 && m.scaleSize <= 7) {
                result.near.push_back(std::move(m));
            }
        }
    }

    auto sortExact = [](const ScaleDetectionMatch& a, const ScaleDetectionMatch& b) {
        if (a.score != b.score) return a.score > b.score;
        if (a.categoryRank != b.categoryRank) return a.categoryRank < b.categoryRank;
        if (a.rootPc != b.rootPc) return a.rootPc < b.rootPc;
        return a.definition->id < b.definition->id;
    };
    auto sortWithAdded = [](const ScaleDetectionMatch& a, const ScaleDetectionMatch& b) {
        if (a.extra != b.extra) return a.extra < b.extra;
        if (a.score != b.score) return a.score > b.score;
        if (a.categoryRank != b.categoryRank) return a.categoryRank < b.categoryRank;
        if (a.scaleSize != b.scaleSize) return a.scaleSize < b.scaleSize;
        if (a.rootPc != b.rootPc) return a.rootPc < b.rootPc;
        return a.definition->id < b.definition->id;
    };
    auto sortNear = [](const ScaleDetectionMatch& a, const ScaleDetectionMatch& b) {
        if (a.outside != b.outside) return a.outside < b.outside;
        if (a.matchPct != b.matchPct) return a.matchPct > b.matchPct;
        if (a.extra != b.extra) return a.extra < b.extra;
        if (a.score != b.score) return a.score > b.score;
        if (a.categoryRank != b.categoryRank) return a.categoryRank < b.categoryRank;
        if (a.rootPc != b.rootPc) return a.rootPc < b.rootPc;
        return a.definition->id < b.definition->id;
    };

    std::sort(result.exact.begin(), result.exact.end(), sortExact);
    std::sort(result.withAdded.begin(), result.withAdded.end(), sortWithAdded);
    std::sort(result.near.begin(), result.near.end(), sortNear);

    if (!result.exact.empty()) {
        result.topTonicPc = result.exact.front().rootPc;
    } else if (!result.near.empty() && pcCount >= 6 && result.near.front().matchPct >= 75) {
        result.topTonicPc = result.near.front().rootPc;
    } else if (!result.withAdded.empty()) {
        result.topTonicPc = result.withAdded.front().rootPc;
    } else if (!result.near.empty()) {
        result.topTonicPc = result.near.front().rootPc;
    }

    return result;
}

} // namespace gitara::theory
