import crypto from "crypto";
import fs from "fs";
import https from "https";
import path from "path";
import type { NextFunction, Request, Response } from "express";
import firebaseConfig from "../firebase-applet-config.json";
import { store } from "./store";

export const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.NETLIFY ||
    process.env.LAMBDA_TASK_ROOT ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.FUNCTIONS_SIGNATURE
);

export function getAllowedAdminEmail(): string {
  const envEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  return envEmail || "kingtanvir800@gmail.com";
}

function getSessionSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (envSecret.length >= 16) return envSecret;

  const adminPass = (process.env.ADMIN_PASSWORD || "").trim();
  if (IS_SERVERLESS) {
    if (adminPass.length > 0) {
      return crypto
        .createHmac("sha256", "vilo-netlify-session-key-v1")
        .update(adminPass)
        .digest("hex");
    }
    const storedHash = store.getAdminAuth()?.passwordHash;
    if (storedHash) {
      return crypto
        .createHmac("sha256", "vilo-netlify-session-key-v1")
        .update(storedHash)
        .digest("hex");
    }
    if (!ephemeralServerlessKey) {
      try {
        const tmpDir = path.join("/tmp", "vilo-data");
        const tmpSecretFile = path.join(tmpDir, ".session-secret");
        if (fs.existsSync(tmpSecretFile)) {
          const saved = fs.readFileSync(tmpSecretFile, "utf-8").trim();
          if (saved.length >= 32) {
            ephemeralServerlessKey = saved;
            return saved;
          }
        }
        if (!fs.existsSync(tmpDir)) {
          fs.mkdirSync(tmpDir, { recursive: true });
        }
        ephemeralServerlessKey = crypto.randomBytes(32).toString("hex");
        fs.writeFileSync(tmpSecretFile, ephemeralServerlessKey, { encoding: "utf-8", mode: 0o600 });
      } catch {
        ephemeralServerlessKey = crypto.randomBytes(32).toString("hex");
      }
    }
    return ephemeralServerlessKey;
  }

  if (cachedLocalSecret) return cachedLocalSecret;

  try {
    const dataDir = path.join(process.cwd(), "server-data");
    const secretFile = path.join(dataDir, ".session-secret");
    if (fs.existsSync(secretFile)) {
      const saved = fs.readFileSync(secretFile, "utf-8").trim();
      if (saved.length >= 32) {
        cachedLocalSecret = saved;
        return saved;
      }
    }
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretFile, generated, { encoding: "utf-8", mode: 0o600 });
    cachedLocalSecret = generated;
    return generated;
  } catch {
    cachedLocalSecret = crypto.randomBytes(32).toString("hex");
    return cachedLocalSecret;
  }
}

let cachedLocalSecret: string | null = null;
let ephemeralServerlessKey: string | null = null;

const ADMIN_COOKIE_NAME = "vilo_admin_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

interface SessionPayload {
  email: string;
  role: "admin";
  iat: number;
  exp: number;
  jti: string;
}

const revokedTokenIds = new Set<string>();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, "hex");
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getClientIp(req: Request): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  return req.ip || req.socket.remoteAddress || "unknown";
}

export function maskIp(ip: string): string {
  if (!ip || ip === "unknown") return "unknown";
  if (ip.includes(".")) {
    const parts = ip.split(".");
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.xxx.xx`;
    }
  }
  if (ip.includes(":")) {
    const parts = ip.split(":");
    return `${parts.slice(0, 3).join(":")}::xxxx`;
  }
  return "masked";
}

export function hashVisitorKey(ip: string, userAgent: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(`${ip}|${userAgent}`)
    .digest("hex")
    .slice(0, 16);
}

export function needsAdminBootstrap(): boolean {
  const envPass = (process.env.ADMIN_PASSWORD || "").trim();
  if (envPass.length > 0) return false;
  return store.getAdminAuth() === null;
}

export function verifyAdminCredentials(email: string, password: string): boolean {
  const cleanEmail = email.trim().toLowerCase();
  const envEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const envPass = (process.env.ADMIN_PASSWORD || "").trim();

  if (envPass.length > 0) {
    const expectedEmail = envEmail || "kingtanvir800@gmail.com";
    return safeCompareStrings(cleanEmail, expectedEmail) && safeCompareStrings(password, envPass);
  }

  const stored = store.getAdminAuth();
  if (!stored) return false;
  return safeCompareStrings(cleanEmail, stored.email.toLowerCase()) && verifyPassword(password, stored.passwordHash);
}

export function createAdminSessionToken(email: string): string {
  const now = Date.now();
  const payload: SessionPayload = {
    email,
    role: "admin",
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: crypto.randomBytes(12).toString("hex"),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyAdminSessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac("sha256", getSessionSecret())
      .update(encoded)
      .digest("base64url");
    if (!safeCompareStrings(sig, expectedSig)) return null;

    const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (decoded.role !== "admin" || !decoded.email || typeof decoded.exp !== "number") {
      return null;
    }
    if (Date.now() > decoded.exp) return null;
    if (revokedTokenIds.has(decoded.jti)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function revokeAdminSessionToken(token: string) {
  const parsed = verifyAdminSessionToken(token);
  if (parsed?.jti) {
    revokedTokenIds.add(parsed.jti);
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function extractAdminTokenFromRequest(req: Request): {
  token: string | null;
  viaCookie: boolean;
} {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[ADMIN_COOKIE_NAME];
  if (cookieToken) {
    return { token: cookieToken, viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string" && proto.toLowerCase().includes("https")) {
    return true;
  }
  return false;
}

export function setAdminSessionCookie(req: Request, res: Response, token: string) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    "HttpOnly",
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearAdminSessionCookie(req: Request, res: Response) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${ADMIN_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function normalizeHostForCompare(rawHost: string): string {
  const clean = rawHost.trim().toLowerCase();
  if (clean.endsWith(":443") || clean.endsWith(":80")) {
    return clean.replace(/:(443|80)$/, "");
  }
  return clean;
}

function isCsrfValid(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }
  const xRequestedWith = req.headers["x-requested-with"];
  const hasCustomHeader = typeof xRequestedWith === "string" && xRequestedWith.toLowerCase() === "xmlhttprequest";

  const origin = req.headers.origin;
  const expectedRaw = (req.headers["x-forwarded-host"] || req.headers.host || "")
    .toString()
    .split(",")[0];
  const expectedHost = normalizeHostForCompare(expectedRaw);

  if (typeof origin === "string" && origin.trim()) {
    try {
      const parsedOrigin = new URL(origin);
      const originHost = normalizeHostForCompare(parsedOrigin.host);
      if (expectedHost && originHost !== expectedHost) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  const referer = req.headers.referer;
  if (typeof referer === "string" && referer.trim() && expectedHost) {
    try {
      const parsedRef = new URL(referer);
      if (normalizeHostForCompare(parsedRef.host) !== expectedHost) {
        return false;
      }
      return hasCustomHeader;
    } catch {
      return false;
    }
  }

  return hasCustomHeader;
}

export interface AuthenticatedRequest extends Request {
  adminEmail?: string;
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const { token, viaCookie } = extractAdminTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  const session = verifyAdminSessionToken(token);
  if (!session) {
    res.status(401).json({ error: "Invalid or expired admin session." });
    return;
  }

  if (viaCookie && !isCsrfValid(req)) {
    res.status(403).json({ error: "CSRF validation failed." });
    return;
  }

  req.adminEmail = session.email;
  next();
}

// Generic sliding-window IP rate limiter
interface RateBucket {
  timestamps: number[];
}

export function createRateLimiter(options: {
  windowMs: number;
  getMaxRequests: () => number;
  message: string;
  skipSuccessfulRequests?: boolean;
}) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const max = Math.max(1, options.getMaxRequests());

    let bucket = buckets.get(ip);
    if (!bucket) {
      bucket = { timestamps: [] };
      buckets.set(ip, bucket);
    }

    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
    if (bucket.timestamps.length >= max) {
      res.status(429).json({ error: options.message });
      return;
    }

    bucket.timestamps.push(now);

    if (options.skipSuccessfulRequests) {
      res.on("finish", () => {
        if (res.statusCode < 400 && bucket) {
          const idx = bucket.timestamps.lastIndexOf(now);
          if (idx !== -1) {
            bucket.timestamps.splice(idx, 1);
          }
        }
      });
    }

    if (buckets.size > 5000) {
      for (const [k, b] of buckets.entries()) {
        if (b.timestamps.every((ts) => ts <= cutoff)) {
          buckets.delete(k);
        }
      }
    }

    next();
  };
}

// Cryptographic Firebase ID token verification using Google public x509 certs (no IAM required)
let cachedFirebaseCerts: Record<string, string> = {};
let cachedFirebaseCertsExpiresAt = 0;

function fetchGoogleCerts(): Promise<Record<string, string>> {
  if (Date.now() < cachedFirebaseCertsExpiresAt && Object.keys(cachedFirebaseCerts).length > 0) {
    return Promise.resolve(cachedFirebaseCerts);
  }
  return new Promise((resolve, reject) => {
    const req = https.get(
      "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com",
      { timeout: 8000 },
      (res) => {
        let data = "";
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => {
          try {
            if (res.statusCode !== 200) {
              reject(new Error(`Failed loading Firebase certs (${res.statusCode})`));
              return;
            }
            const parsed = JSON.parse(data) as Record<string, string>;
            const cc = String(res.headers["cache-control"] || "");
            const match = cc.match(/max-age=(\d+)/i);
            const maxAgeSec = match ? Math.max(60, Number(match[1])) : 3600;
            cachedFirebaseCerts = parsed;
            cachedFirebaseCertsExpiresAt = Date.now() + maxAgeSec * 1000;
            resolve(parsed);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("Timed out fetching Google public certificates."));
    });
  });
}

export async function verifyFirebaseAdminIdToken(
  idToken: string
): Promise<{ email: string; uid: string } | null> {
  if (!idToken || typeof idToken !== "string") return null;
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;

  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8")) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== "RS256" || !header.kid) return null;

    const projectId = firebaseConfig.projectId;
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!payload.sub || typeof payload.sub !== "string" || payload.sub.length > 128) return null;
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) return null;

    const email = String(payload.email || "").trim().toLowerCase();
    if (!email || payload.email_verified !== true) return null;

    const allowedAdmin = getAllowedAdminEmail();
    const storedEmail = store.getAdminAuth()?.email?.trim().toLowerCase();
    const isAdminEmail =
      safeCompareStrings(email, allowedAdmin) ||
      (storedEmail ? safeCompareStrings(email, storedEmail) : false);
    if (!isAdminEmail) return null;

    const certs = await fetchGoogleCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signature = Buffer.from(sigB64, "base64url");
    const validSig = verifier.verify(cert, signature);
    if (!validSig) return null;

    return { email, uid: payload.sub };
  } catch {
    return null;
  }
}
