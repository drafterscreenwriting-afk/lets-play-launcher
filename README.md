# Let's play launcher

A desktop launcher (Electron) for the Let's play games.

1. First launch asks where to put games. It suggests `Documents/lets play`.
2. The Store lists every game as uninstalled. **Install** copies the game into the chosen folder.
3. Installed games appear in the Library. **Play** opens the installed file in its own window.

## Run it

    npm install
    npm start

## Build installers for your website

    npm run dist:win     # Windows .exe installer (run on Windows)
    npm run dist:mac     # macOS .dmg (run on a Mac)
    npm run dist:linux   # Linux AppImage

Installers land in `dist/`. Build each one on its own operating system.

## Add or change a game

1. Put the .html file in `games/`.
2. Add an entry to `games.json` (id, name, folder, file, color, tag, desc).
3. Add its icon to `renderer/art.js` under the same id.

## Good to know

- Games stay bundled inside the launcher and are copied out on Install, so no server is needed.
- Your games load three.js, PeerJS and Google Fonts from the internet, so most need a connection to run. FPS Chess multiplayer needs one anyway.
- Each game saves progress in its own private storage inside the launcher's app data, not in the install folder. Uninstalling keeps saves, so reinstalling brings progress back.
- The Retail Tycoon "Cloak" button is hidden inside the launcher (see `hideCss` in `games.json`).
- F11 toggles fullscreen in a game window.
- Add `build/icon.png` (512x512) for a custom app icon.
- Unsigned installers trigger Windows SmartScreen and macOS Gatekeeper warnings. Code signing removes them.

## Build without using a terminal (GitHub)

1. Make a free account at github.com and create a new repository named `lets-play-launcher`.
2. Click "uploading an existing file", drag in everything from this folder, and commit.
   If `.github` didn't upload, click Add file > Create new file, name it `.github/workflows/build.yml`, and paste in BUILD-WORKFLOW.yml.
3. Open the Actions tab, pick "Build installers", click Run workflow.
4. After about 5 minutes, open the finished run and download the installers from the Artifacts list.
