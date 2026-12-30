# Apka Gitarowa

Samodzielna aplikacja gitarowa na Windows i Linux, oparta na C++20, WebGL2 oraz WASM i działająca offline w jednym pliku. Łączy interaktywny gryf i teorię muzyki, układanie progresji akordów, trening techniki, wielościeżkowy edytor **Studio TAB**, **Wizualizer 3D** oraz stroik i rozpoznawanie dźwięków z mikrofonu na żywo.

---

## Najważniejsze funkcje

- **Gryf i Teoria** — interaktywny gryf dla różnych strojów i liczby strun, skale z opcjonalnym wyróżnieniem szkieletu pentatoniki, **wykrywanie skali na żywo** (ważone dopasowanie toniki i tolerancja nut przejściowych), koło kwintowe, akordy, przewroty oraz wybór zakresu progów.
- **Trening** — Sweep Picking z całą kolejnością lub izolacją klikniętego taktu, arpeggia, flażolety oraz kształcenie słuchu.
- **Kompozytor** — układanie progresji akordów z podpowiedziami harmonicznymi w trybach *Auto / Podtrzymaj / Domknij* oraz ścisłym lub z kolorem, przełączanie równoważnych pozycji i oktaw dla własnych chwytów, zintegrowany **Asystent AI** (opcjonalnie Google AI Studio, DeepSeek lub OpenAI-compatible przez lokalne proxy, 8 szablonów gatunkowych offline, kompilator rytmu i animowana maskotka gitarowa), **eksport i kopiowanie sekcji lub całego utworu do MP3** (128 kbps offline, kopiowanie gotowego pliku do schowka systemowego), Pulpit Biblioteki z folderami i bezpośredni eksport do Studio TAB.
- **Studio TAB** — wielościeżkowy edytor tabulatury i nut z trybami `Edycja / Odsłuch`, pętlą A–B, bezpośrednim edytorem BPM, klockowym metronomem, sekwencerem perkusji, obsługą SoundFont2 `.sf2`, importem rytmiki i automatycznym generowaniem ścieżki basowej z Kompozytora/AI oraz importem **GP3–GP5, MIDI i JSON** i eksportem GP5, MIDI i JSON.
- **Wizualizer 3D** — gryf 3D WebGL2 zsynchronizowany z tabulaturą: 2 przełączane style widoku `Nuty` oraz `Progi Pro`, szklana kulka 3D, mikser ścieżek, grupowany wybór źródła tabulatury i 5 modeli gitar: *Superstrat*, *Superstrat FR / Floyd Rose*, *Les Paul*, *Akustyk*, *Bas 4-str.* Za gitarą do wyboru 4 scenerie 3D: ciemne tło (domyślne), studio nagraniowe, klub z cegły i neonem lub pustynia o zachodzie. Kamera: suwak kąta 0–75°, środkowy przycisk myszy + przeciągnięcie przesuwa wzdłuż gryfu, kółko przybliża, dwuklik resetuje.
- **Stroik DSP i Mikrofon na żywo** — stabilizowany stroik z kalibracją A4 w zakresie 432–448 Hz oraz polifoniczne rozpoznawanie dźwięków i akordów przez **PitchPlease WASM** i [dechorder](https://github.com/Airflame/dechorder), współpracujące z wykrywaniem skali na żywo.

---

## Pobranie i uruchomienie — Windows

Aplikacja jest spakowana w jednym pliku wykonywalnym i nie wymaga instalacji żadnych dodatkowych programów.

1. **Pobierz plik `ApkaGitarowa.exe`:**
   - Bezpośrednie pobranie najnowszej wersji: https://github.com/AlKrul/gitara-apka/releases/latest/download/ApkaGitarowa.exe
   - Strona wydania `latest`: https://github.com/AlKrul/gitara-apka/releases/tag/latest
2. **Uruchom aplikację:** zapisz `ApkaGitarowa.exe` w dowolnym folderze, np. `C:\ApkaGitarowa`, i kliknij go dwukrotnie. Aplikacja otwiera własne okno w trybie Microsoft Edge `--app` bez okna konsoli i zamyka się czysto po jego zamknięciu.
3. **Pierwsze uruchomienie i Windows SmartScreen:** ponieważ plik open-source nie ma płatnego certyfikatu EV, system Windows może pokazać ostrzeżenie *„System Windows ochronił ten komputer”* → kliknij **Więcej informacji → Uruchom mimo to**.

### Aktualizacje i dane

- Przy uruchomieniu aplikacja sprawdza `manifest.json` wydania `latest` z weryfikacją SHA-256 i sama aktualizuje plik `.exe`. Możesz kliknąć **Pomiń** lub nacisnąć `Esc`, aby uruchomić ją od razu offline.
- Instalowane są tylko wydania o wyższym numerze. Jeśli nowa wersja zakończy się, zanim wyświetli interfejs, aplikacja sama wraca do poprzedniej i pomija wadliwe wydanie.
- Twoje ustawienia i własna biblioteka (`settings.json`, `user_library/`) zapisują się w `%APPDATA%\ApkaGitarowa`, dzięki czemu aktualizacje ich nie nadpisują.

### Parametry uruchomienia

| Parametr | Działanie |
|---|---|
| `--portable` | Zapisuje `settings.json` i `user_library/` w folderze obok pliku `.exe` zamiast w `%APPDATA%` |
| `--no-update` | Pomija sprawdzanie aktualizacji — działa też zmienna środowiskowa `GITARA_NO_UPDATE=1` |
| `--version` | Wyświetla numer wersji, skrót commita i repozytorium aktualizacji |
| `--headless-check` | Sprawdza spójność API i wbudowanych zasobów — kod `0` oznacza poprawny wynik |

---

## Budowanie ze źródeł

### Linux / WSL

1. **Zainstaluj wymagane narzędzia na Ubuntu / Debianie:**
   ```sh
   sudo apt update && sudo apt install -y g++ make cmake python3 nodejs
   ```
   Wymagany jest kompilator C++20 GCC 13+ lub Clang 16+, CMake 3.24+, Python 3 oraz Node.js 18+ do testów JS.

2. **Pobierz repozytorium:**
   ```sh
   git clone https://github.com/AlKrul/gitara-apka.git
   cd gitara-apka
   ```

3. **Zbuduj i uruchom:**
   - **Tryb deweloperski** — wczytuje `app/ui/DesktopGuiHtml.h` oraz `web/` na żywo z dysku:
     ```sh
     make all
     ./build/GitaraApp
     ```
   - **Samodzielna binarka z wbudowanymi zasobami** przez flagę `EMBED_ASSETS=1`:
     ```sh
     EMBED_ASSETS=1 make build/GitaraApp
     ./build/GitaraApp --headless-check
     ./build/GitaraApp
     ```
   Kompilator można nadpisać np. przez `make CXX=clang++`.

4. **Testy i pełna weryfikacja:**
   ```sh
   # Testy C++, wszystkie testy JS, przebudowa EMBED_ASSETS=1 oraz --headless-check
   make verify

   # Same testy JS
   node --test tests/*.mjs
   ```

### Windows

Wymagane narzędzia: **Visual Studio Build Tools** z pakietem C++, **CMake 3.24+** oraz **Python 3**.

- **Szybkie budowanie skryptem `build.bat`** — tworzy plik `dist\ApkaGitarowa.exe` i obsługuje flagi `--no-tests` oraz `--clean`. Taki build ma oznaczenie `dev` i nie aktualizuje się automatycznie, więc wydanie z GitHuba go nie nadpisze:
  ```bat
  build.bat
  ```
- **Alternatywnie bezpośrednio przez CMake:**
  ```bat
  cmake -B build -DGITARA_BUILD_JUCE_APP=OFF -DGITARA_BUILD_DESKTOP_APP=ON -DGITARA_BUILD_TESTS=ON -DGITARA_BUILD_COMMIT=dev
  cmake --build build --config Release --parallel
  ctest --test-dir build --output-on-failure -C Release
  ```

Każdy push na gałąź `main` automatycznie uruchamia workflow `.github/workflows/release-windows.yml` w [GitHub Actions](https://github.com/AlKrul/gitara-apka/actions), który najpierw wykonuje pełne CI (`ci.yml`), a dopiero po jego powodzeniu buduje i publikuje nowe `ApkaGitarowa.exe` pod tagiem `latest`.

---

## Struktura repozytorium

| Katalog / plik | Zawartość |
|---|---|
| `libs/theory` | Teoria muzyki w C++20: dźwięki, interwały, skale, akordy, gryf, arpeggia |
| `libs/score` | Model zapisu nutowego/TAB, kodek JSON oraz eksport GP5 i MIDI |
| `libs/dsp` | Detekcja wysokości dźwięku, ataku i akordów, synteza Karplus-Strong |
| `libs/engine` | Silnik ćwiczeń, metronom, kształcenie słuchu, progresje i sesje |
| `app/` | Punkt wejścia `Main.cpp`, wbudowany interfejs `DesktopGuiHtml.h`, warstwa platformowa, auto-updater, klient/proxy AI (`AiHttpClient`) i natywna obsługa schowka systemowego w `app/platform/` |
| `web/` | Moduły JS: `chordComposer.js`, `ai/` (Kompozytor AI, kompilator rytmu, wzorce gatunków, maskotka), `audio/` i `vendor/lamejs/` (eksport MP3 offline), `studio/`, `guitar3d/`, `neckVisualizer3d.js`, `dsp/`, `PitchPlease` WASM, `dechorder` |
| `tools/` | Pakowanie zasobów `GITAPAK1` w `pack_assets.py`, ikony i manifesty wydań |
| `tests/` | Testy C++ w `test_main.cpp` oraz testy jednostkowe i regresyjne JS |
| `Makefile`, `CMakeLists.txt`, `build.bat` | Skrypty budowania i weryfikacji dla Linuxa, WSL i Windowsa |
