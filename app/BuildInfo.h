#pragma once

#ifndef GITARA_APP_VERSION
#define GITARA_APP_VERSION "0.1.0"
#endif

#ifndef GITARA_BUILD_COMMIT
#define GITARA_BUILD_COMMIT "dev"
#endif

#ifndef GITARA_BUILD_SHORT_COMMIT
#define GITARA_BUILD_SHORT_COMMIT "dev"
#endif

// Rosnący numer wydania z CI; 0 oznacza build lokalny, którego auto-updater nie podmienia.
#ifndef GITARA_BUILD_NUMBER
#define GITARA_BUILD_NUMBER 0
#endif

#ifndef GITARA_BUILD_TIMESTAMP
#define GITARA_BUILD_TIMESTAMP "local"
#endif

#ifndef GITARA_UPDATE_REPO
#define GITARA_UPDATE_REPO "AlKrul/gitara-apka"
#endif

#ifndef GITARA_UPDATE_TAG
#define GITARA_UPDATE_TAG "latest"
#endif
