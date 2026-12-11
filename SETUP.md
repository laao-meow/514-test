# Setting up sync and putting the app online

You need two free accounts: **Supabase** (stores your data so the phone and computer share it) and somewhere to **host** the app (GitHub Pages or Netlify). It takes about 15 minutes, once.

The app works without any of this on a single device; this is only for syncing.

---

## 1. Create the Supabase project (≈5 min)

1. Go to **supabase.com** → *Start your project* → sign up (GitHub or email).
2. **New project**. Name it e.g. `question-bank`, set a database password (save it in your password manager; the app never needs it), and pick the region closest to you (e.g. *London*). Wait ~2 minutes while it builds.
3. Left sidebar → **SQL Editor** → *New query*. Open `supabase/schema.sql` from this project, copy **all** of it, paste it in, and press **Run**. You should see *Success. No rows returned.*
4. Left sidebar → **Authentication** → **Sign In / Providers** → **Email**:
   - Easiest: turn **Confirm email** *off* and save. You can then sign in straight away.
   - If you leave it on, you'll get a confirmation email when you create your account; also set **Authentication → URL Configuration → Site URL** to your app's web address from step 2 below, so the link opens the app.
5. Left sidebar → **Project Settings** → **API Keys** (or **Data API**). Copy:
   - the **Project URL** (looks like `https://abcdefgh.supabase.co`), and
   - the **anon public** key (or the **publishable** key: starts with `sb_publishable_`).

   ⚠️ Never use the **service_role** / **secret** key in the app.

> **Free tier note:** Supabase pauses free projects after about a week with no activity. If that happens the app keeps working offline and shows *Sync problem*; open the Supabase dashboard and press **Restore project**, and it syncs again. Using the app regularly keeps it awake.

## 2. Put the app online (≈5 min)

Your phone needs a web address to open the app. Pick **one**:

### Option A: GitHub Pages (recommended: updates automatically)
1. Create an empty repository on GitHub (it can be private if your GitHub plan allows Pages on private repos; otherwise public is fine, since your *data* never goes in the repo).
2. Push this project to it (or ask Claude to).
3. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. *(Optional)* **Settings → Secrets and variables → Actions → Variables** → add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with the values from step 1.5. Then you won't need to paste them on each device.
5. **Actions** tab → *Deploy to GitHub Pages* → *Run workflow* (it also runs on every push). When it's green, your app is at `https://<your-username>.github.io/<repo-name>/`.

### Option B: Netlify Drop (no GitHub needed)
1. On a computer with Node.js: in this folder run `npm install` then `npm run build`.
2. Go to **app.netlify.com/drop**, sign up, and drag the **`dist`** folder onto the page.
3. You get an address like `https://random-name.netlify.app`. (To update later, drag a new `dist` onto *Deploys* in that site.)

## 3. Install it and sign in

1. **Computer:** open the address in Chrome or Edge → install icon in the address bar (or menu → *Install*).
   **iPhone:** open it in **Safari** → Share → **Add to Home Screen**.
   **Android:** open it in Chrome → menu → **Install app**.
2. In the app: **Settings → Sync between devices**.
   - If you didn't do step 2A.4, paste the **Project URL** and **key** and press **Connect** (once per device).
   - First device: **Create account**. Other devices: **Sign in** with the same email and password.
3. The dot in the top corner shows sync status: green = synced, blue = syncing, amber = offline (changes are saved and sync when you reconnect), red = a problem (it retries automatically; details in Settings).

### What syncs
- Subjects, subcategories, questions, cropped question & mark-scheme images, every attempt (marks and time), and your weighting settings.
- **Not synced:** the original uploaded PDFs (they stay on the device you cropped them on, to save space), and a practice question that's half-way through.
- If the same thing is changed on two devices while offline, the most recent change wins.
