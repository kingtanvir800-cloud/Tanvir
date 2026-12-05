import serverless from "serverless-http";
import { app } from "../server";

export const handler = serverless(app, {
  binary: [
    "image/*",
    "video/*",
    "audio/*",
    "application/octet-stream",
    "application/vnd.android.package-archive",
  ],
});

export default handler;
