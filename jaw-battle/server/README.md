# JAW BATTLE players + gifts (for a grown-up)

When someone opens JAW BATTLE they pick a **made-up nickname** (the game tells them not to use real names).
This small Cloudflare Worker keeps the list of nicknames so the game boss can **see who plays** and **give people coins, skins or guns**.

## What it stores
Only the nickname, a scrambled version of their secret code (never the code itself), their saved game progress, when they joined, when they were last seen, and any gifts waiting for them. No real names, no emails, no IP addresses.
Each player gets a secret token that stays inside their own browser, so nobody can pick up someone else's gifts by typing their nickname.

## Set it up (one time)
1. In Cloudflare, create a **Worker** and paste in `players-worker.mjs` (or add these routes to the arcade's existing worker).
2. Create a **KV namespace** and bind it to the worker with the name `JAW_KV`.
3. Make up a long secret and save it as a Worker **secret** named `ADMIN_TOKEN`
   (`wrangler secret put ADMIN_TOKEN`). Never type it into the game files or share it.
4. Deploy, then open `jaw-battle/index.html` and change `const PLAYER_API = '';` to the worker's https address.
5. Give gifts with `admin.html` (open it, paste the server address and your token). Players get gifts the next time the game opens.

## Routes
- `POST /players/jaw-battle` `{name}` -> `{name, token}`  (409 if the nickname is taken). Reserved nicknames (like JWTB, listed in `RESERVED`) need the boss password in the `Authorization` header, so only the game boss can have them.
- `POST /login` `{name, code}` -> `{name, token, save}` (sign in with the nickname and the secret code; 5 wrong tries = wait 10 minutes)
- `POST /admin/code` `{name, code}` (boss only) sets a new secret code
- `POST /claim` `{name, token}` -> `{gifts:[{coins?, skin?, gun?, note?}]}` (and clears them)
- `GET /board` (anyone) = the rank board. `POST /claim` also takes `earned` (points the player earned by playing).
- Ranks: every 5000 points is one rank (Silver, Gold, Platinum, Diamond). `POST /admin/points` `{name, points}` moves someone up or down.
- `GET /admin/players`, `POST /admin/points` and `POST /admin/gift` need the header `Authorization: Bearer <ADMIN_TOKEN>`
