PRECONEXA TAKEOFF: OFFLINE COPY

To run it: double-click "Start Takeoff.bat". Your browser opens the tool. Use Chrome or Edge.
The first time, leave it open for about a minute with internet on, so the app and its text reader (OCR) save themselves on this computer.
After that it works with no internet. To open it like a normal program, click the install icon in the address bar (Install Takeoff).
Your PDFs and takeoffs stay on this computer. Save takeoffs with Ctrl+S or File > Save takeoff.

Folders:  app\ = the ready-to-run program.   source\ = every source file, to build it again or turn it into a desktop app later.
To rebuild from source (needs Node.js 20+):  cd source  then  npm install  then  npm run build.  The result is source\dist.
Desktop app later: the dist folder uses relative paths, so it drops straight into Electron or Tauri without changes.
