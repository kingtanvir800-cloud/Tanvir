import serverless from "serverless-http";
import { app } from "../../server";

// Wrap the Express app for Netlify Functions, preserving binary responses and stripping function basePath.
export const handler = serverless(app, {
  basePath: "/.netlify/functions/api",
  binary: [
    "image/*",
    "video/*",
    "audio/*",
    "application/octet-stream",
    "application/vnd.android.package-archive",
  ],
});
