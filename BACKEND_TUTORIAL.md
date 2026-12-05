# 🚀 Social Video Downloader Node.js Backend Tutorial

Welcome! If you are a beginner looking to understand how to build a social media video downloader (like TikTok, Reels, YouTube) with a custom Express backend and **yt-dlp**, this guide explains every single step from scratch.

---

## 🛠️ Step 1: What is `yt-dlp`?
`yt-dlp` is a highly optimized command-line utility (written in Python) that can parse and extract video and audio files from over a thousand platforms, including TikTok, Instagram, YouTube, and Facebook.

Unlike basic web scrapers that easily break when websites change their CSS, `yt-dlp` handles:
* Bypassing CDN throttling
* Resolving hot-link protection
* Decrypting raw video streams
* Generating direct download URLs (CDNs)

---

## 💻 Step 2: Set Up Local Environment

### 1. Install Python
Since `yt-dlp` is written in Python, download and install it on your computer:
* **Windows**: Download python from [python.org](https://www.python.org/) (make sure to check "Add Python to PATH" during installation).
* **Mac**: Open terminal and run `brew install python`.

### 2. Install yt-dlp
Once Python is installed, run this simple command in your terminal to install `yt-dlp` globally:
```bash
pip install yt-dlp
# Or if pip is not configured:
python -m pip install yt-dlp
```

---

## ⚙️ Step 3: Node.js Express Backend Integration

Inside `/server.ts`, we write highly readable Code that launches `yt-dlp` dynamically whenever a user clicks "Extract Video".

### Complete Beginner Code Blueprint:

```javascript
const express = require("express");
const { exec } = require("child_process");
const { promisify } = require("util");

// promisify converts callback-based functions (like exec) into modern Async/Await promises!
const execPromise = promisify(exec);

const app = express();
app.use(express.json());

app.post("/api/analyze", async (req, res) => {
  const { url } = req.body;
  
  if (!url) {
    return res.status(400).json({ error: "Please provide a social media URL!" });
  }

  // 1. Build the Terminal Command
  // -j tells yt-dlp to print full metadata as a raw JSON string
  const command = `yt-dlp -j --no-playlist "${url}"`;

  try {
    // 2. Execute command inside terminal
    const { stdout } = await execPromise(command, { timeout: 15000 });
    
    // 3. Parse JSON returned by yt-dlp
    const videoData = JSON.parse(stdout);

    // 4. Return formatted data back to frontend UI
    res.json({
      status: "success",
      title: videoData.title,                      // Video title string
      creator: videoData.uploader,                  // TikTok @handle
      thumbnail: videoData.thumbnail,              // Thumbnail image link
      duration: videoData.duration,                // Video duration in seconds
      views: videoData.view_count,                  // Current views count
      downloadUrl: videoData.url,                  // Direct raw high-speed download link!
    });

  } catch (error) {
    console.error("Extraction error:", error);
    res.status(500).json({ error: "Could not parse video. Please verify the link is public!" });
  }
});

app.listen(3000, () => console.log("Backend running on http://localhost:3000"));
```

---

## 🔍 Step 4: Step-by-Step Logic Breakdown

### 1. The Child Process Wrapper
Node.js standard code runs in a single-threaded sandbox. To run a terminal application like `yt-dlp`, we import `exec` from `"child_process"`. 
```javascript
const { exec } = require("child_process");
```
This tells Node to open a temporary background command-prompt, execute our command, collect the text outcome, and send it back.

### 2. Safeguarding with Timeouts
Scraping tasks can occasionally hang if a link is dead. We resolve this by adding `{ timeout: 15000 }` (15 seconds) so our backend never stays frozen!

### 3. Serving Direct High-Speed Downloads
The direct `downloadUrl` returned in `videoData.url` is a secure CDN (Content Delivery Network) address. When the user clicks the "Download" button on the frontend, we can route them directly to this URL, or configure a local proxy endpoint to stream the bytes directly, safeguarding confidentiality.

---

## 🔥 Step 5: Start the Applet
Your local dev server is powered by Vite and dynamic TypeScript stripping!
1. Start development mode:
   `npm run dev`
2. Run build suite:
   `npm run build`
