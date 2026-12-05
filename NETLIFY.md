# Deploying VILO to Netlify

This project is configured with Netlify Serverless Functions (`netlify/functions/api.ts`), SPA routing, and Vite PWA builds.

## 1. Push to GitHub / GitLab / Bitbucket
```bash
git add .
git commit -m "Prepare VILO for Netlify deployment"
git push origin main
```

## 2. Import in Netlify
1. Log in to [Netlify](https://www.netlify.com/) and click **Add new site** -> **Import an existing project**.
2. Select your repository.
3. Netlify reads `netlify.toml` automatically:
   - **Build command**: `npm run build`
   - **Publish directory**: `dist`
   - **Functions directory**: `netlify/functions`

## 3. Recommended Environment Variables
In Netlify under **Site configuration** -> **Environment variables**, add:
- `ADMIN_EMAIL`: Your administrator login email for `/admin`.
- `ADMIN_PASSWORD`: A strong password for `/admin` login across serverless restarts.
- `SESSION_SECRET`: A random secret string (at least 32 characters) so admin login sessions remain valid across serverless instances.
- `RAPIDAPI_KEY` *(optional)*: Server-side RapidAPI key for enhanced social video extraction.

## 4. Enable Google Sign-In on Your Live Domain
If users sign in with Google on your deployed Netlify URL:
1. Open **Firebase Console** -> **Authentication** -> **Settings** -> **Authorized domains**.
2. Add your live domain (for example `your-site.netlify.app` or custom domain).

> Note: Netlify Functions use ephemeral `/tmp` storage for runtime file writes. Configure `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `SESSION_SECRET` via Netlify Environment Variables for permanent production admin login.
