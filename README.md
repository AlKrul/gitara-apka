# Apka Gitarowa

Aplikacja gitarowa w C++20 łącząca teorię muzyki na gryfie, **Kompozytora Progresji** (z kierunkami progresji, trybem praktycznym skali i Pulpitem Biblioteki), edytor wielościeżkowy **Studio TAB** (eksport GP5/MIDI, perkusja, SoundFont2), precyzyjny **stroik DSP** oraz hybrydowy silnik rozpoznawania dźwięków i akordów na żywo (**PitchPlease WASM** + [dechorder](https://github.com/Airflame/dechorder)).

---

## Jak uruchomić aplikację

### 1. Najprostszy start — Windows bez WSL (gotowy plik `.exe`)

Nie musisz instalować WSL, VS Code, Pythona ani Node.js. Cały interfejs, silnik WASM i modele są spakowane w jednym pliku wykonywalnym.

1. **Pobierz gotowy plik `ApkaGitarowa.exe` z GitHub Releases:**
   - **Bezpośrednie pobranie (zawsze najnowsza wersja z `main`):** https://github.com/AlKrul/gitara-apka/releases/latest/download/ApkaGitarowa.exe
   - **Strona wydania (`latest`):** https://github.com/AlKrul/gitara-apka/releases/tag/latest
   - **Status automatycznego budowania (GitHub Actions):** https://github.com/AlKrul/gitara-apka/actions
2. Zapisz `ApkaGitarowa.exe` w dowolnym folderze (np. `C:\ApkaGitarowa`) i kliknij go dwukrotnie. Aplikacja otworzy dedykowane okno Microsoft Edge (`--app`) bez okna konsoli i zamyka się czysto po jego zamknięciu.
3. **Pierwsze uruchomienie (Windows SmartScreen):** ponieważ plik open-source nie posiada płatnego certyfikatu EV, Windows może wyświetlić komunikat *„System Windows ochronił ten komputer”* → kliknij **Więcej informacji → Uruchom mimo to**.
4. **Automatyczne aktualizacje i zapis danych:** przy każdym uruchomieniu aplikacja sprawdza `manifest.json` wydania `latest` (z weryfikacją SHA-256) i sama aktualizuje plik `.exe`; w każdej chwili możesz kliknąć **Pomiń** (`Esc`), żeby uruchomić ją od razu offline. Twoje ustawienia i własna biblioteka (`settings.json`, `user_library/`) zapisują się w `%APPDATA%\ApkaGitarowa`, dzięki czemu aktualizacje ich nie nadpisują.

#### Opcjonalne flagi linii poleceń (`ApkaGitarowa.exe`)
- `--no-update` — pomija sprawdzanie aktualizacji na GitHubie (działa też zmienna środowiskowa `GITARA_NO_UPDATE=1`)
- `--portable` — zapisuje `settings.json` i `user_library/` w folderze obok pliku `.exe` zamiast w `%APPDATA%`
- `--headless-check` — sprawdza spójność API teorii i wbudowanych zasobów (`0` = OK)
- `--version` — wyświetla numer wersji, skrót commita i repozytorium aktualizacji

#### Opcjonalne budowanie własnego `.exe` bezpośrednio na Windows (bez WSL)
Jeśli chcesz skompilować plik `dist\ApkaGitarowa.exe` lokalnie na Windows:
1. Zainstaluj **Visual Studio Build Tools** (pakiet C++), **CMake 3.24+** oraz **Python 3**.
2. W folderze repozytorium uruchom dwuklikiem lub z wiersza poleceń:
   ```bat
   build.bat
   ```
   Skrypt zbuduje projekt (`--no-tests` pomija testy, `--clean` czyści `build\`) i umieści gotowy plik w `dist\ApkaGitarowa.exe`. Każdy push na gałąź `main` uruchamia też workflow `.github/workflows/release-windows.yml`, który automatycznie aktualizuje wydanie `latest` na GitHubie.

---

### 2. Uruchomienie dla użytkowników z WSL / Linux (ze źródeł)

1. **Zainstaluj wymagane narzędzia (Ubuntu / Debian w WSL):**
   ```sh
   sudo apt update && sudo apt install -y g++ make cmake python3 nodejs
   ```
   *(Kompilator C++20: GCC 13+ lub Clang 16+, CMake 3.24+, Python 3 oraz Node.js 18+ do testów JS.)*

2. **Pobierz repozytorium i wejdź do katalogu:**
   ```sh
   git clone https://github.com/AlKrul/gitara-apka.git
   cd gitara-apka
   ```

3. **Zbuduj i uruchom przez `make`:**
   - **Tryb deweloperski** (wczytuje `app/ui/DesktopGuiHtml.h` i `web/` na żywo z dysku, ustawienia trzyma w `.apka_gitara_settings.json` i `user_library/`):
     ```sh
     make all
     ./build/GitaraApp
     ```
   - **Samodzielna binarka z wbudowanymi zasobami** (`EMBED_ASSETS=1`):
     ```sh
     EMBED_ASSETS=1 make build/GitaraApp
     ./build/GitaraApp --headless-check   # kod wyjścia 0 = OK
     ./build/GitaraApp
     ```
   Możesz też zmienić kompilator, np. `make CXX=clang++`.

4. **Alternatywnie — budowanie przez CMake:**
   ```sh
   cmake -B build -DGITARA_BUILD_JUCE_APP=OFF -DGITARA_BUILD_DESKTOP_APP=ON -DGITARA_BUILD_TESTS=ON
   cmake --build build --config Release --parallel
   ctest --test-dir build --output-on-failure -C Release
   ```
   Powstaje samodzielna binarka `build/ApkaGitarowa` (Linux/WSL) lub `build/Release/ApkaGitarowa.exe` (Windows) z wbudowanym katalogiem `web/`.

5. **Uruchamianie wszystkich testów (C++ oraz JS):**
   ```sh
   # Testy jednostkowe C++
   make test

   # Testy JS: dechorder, DSP/PitchPlease, kształcenie słuchu, Studio TAB, Kompozytor i stroik
   node tests/dechorder_web_test.mjs
   node tests/dsp_web_test.mjs
   node tests/ear_web_test.mjs
   node tests/studio_web_test.mjs
   node tests/chord_composer_test.mjs
   node tests/tuner_dsp_test.mjs
   ```

---

## Struktura repozytorium

| Katalog / plik | Zawartość |
|---|---|
| `libs/theory` | Teoria muzyki w C++20 (dźwięki, interwały, skale, akordy, gryf, arpeggia) |
| `libs/score` | Model zapisu nutowego/TAB, kodek JSON oraz eksport GP5 i MIDI |
| `libs/dsp` | Silnik analizy wysokości dźwięku, detekcja ataku i akordów, synteza Karplus-Strong |
| `libs/engine` | Silnik ćwiczeń, metronom, kształcenie słuchu, progresje i sesje |
| `app/` | Punkt wejścia (`Main.cpp`), wbudowany interfejs (`DesktopGuiHtml.h`) i platforma/updater (`app/platform/`) |
| `web/` | Moduły JS (Kompozytor, Studio TAB, filtr stroika DSP, port dechorder i PitchPlease WASM) |
| `tools/` | Pakowanie zasobów (`pack_assets.py`), generowanie ikon (`make_icon.py`) i manifestów (`make_manifest.py`) |
| `tests/` | Testy C++ (`test_main.cpp`) oraz testy modułów JS |
| `build.bat` | Skrypt budowania samodzielnego `dist\ApkaGitarowa.exe` bezpośrednio na Windows |
