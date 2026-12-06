# JAW BATTLE room-code server (for a grown-up)

The game can connect two players with **long copy-and-paste codes** (works with no server).
This tiny server makes it easier: the host gets a **4-digit code** (like 4261), the friend types it in, done.

## What it does
- Stores each game's connection info for at most 10 minutes (or until the friend joins), then forgets it.
- Does **not** run the game, and has no chat, names or accounts.
- Connection info contains the two players' internet addresses (IPs) for a few minutes, so please run it yourself and don't log it.

## How to run it
1. Install Node.js (version 16 or newer). No other installs are needed.
2. Run:  `node signal-server.js`  (set a port with `PORT=8787`).
3. The game page is on **https**, so the server must also be reachable over **https**
   (use a host that gives you https, or put it behind a reverse proxy).
4. Tell the game where it is: open `jaw-battle/index.html` and change the line
   `const SIGNAL_URL = '';` to your address, like `const SIGNAL_URL = 'https://your-server.example.com';`
   (or, on one computer, open **Play with a friend → ⚙️ Server** and paste it there).

If `SIGNAL_URL` is empty, the game keeps using the long copy-and-paste codes.
