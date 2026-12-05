# Deploying VILO to Vercel (ভার্সেল ডিপ্লয়মেন্ট গাইড)

এই প্রজেক্টটি Vercel-এ সহজে ডিপ্লয় করার জন্য প্রস্তুত করা হয়েছে। নিচে ধাপে ধাপে নির্দেশিকা দেওয়া হলো:

## 1. Push to GitHub / GitLab / Bitbucket
আপনার কোড যেকোনো একটি Git রিপোজিটরিতে (যেমন GitHub) পুশ করুন:
```bash
git add .
git commit -m "Prepare VILO for Vercel deployment"
git push origin main
```

## 2. Import into Vercel
1. [Vercel Dashboard](https://vercel.com/)-এ লগইন করুন এবং **Add New...** -> **Project** ক্লিক করুন।
2. আপনার GitHub রিপোজিটরি সিলেক্ট করুন (Import)।
3. Vercel স্বয়ংক্রিয়ভাবে `vercel.json` কনফিগারেশন ডিটেক্ট করবে:
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
   - **Framework**: Other / Vite

## 3. Environment Variables সেটিং
Vercel ড্যাশবোর্ডে প্রজেক্টের **Settings** -> **Environment Variables** এ গিয়ে নিচের ভেরিয়েবলগুলো যুক্ত করুন:
- `ADMIN_EMAIL`: আপনার এডমিন প্যানেল ইমেইল (যেমন: `admin@vilo.com`)
- `ADMIN_PASSWORD`: এডমিন পাসওয়ার্ড (নিরাপদ পাসওয়ার্ড)
- `SESSION_SECRET`: যেকোনো র‍্যান্ডম বড় সিক্রেট স্ট্রিং (কমপক্ষে ৩২ ক্যারেক্টার)

## 4. Deploy ক্লিক করুন!
সবকিছু সেট করার পর **Deploy** বাটনে ক্লিক করুন। কয়েক সেকেন্ডের মধ্যে আপনার ওয়েবসাইট লাইভ হয়ে যাবে!

> **Note:** যদি Google Sign-In বা Firebase ব্যবহার করেন, তবে Firebase Console -> Authentication -> Settings -> Authorized Domains-এ গিয়ে আপনার Vercel ডোমেইনটি (যেমন `your-project.vercel.app`) যুক্ত করে দিন।
