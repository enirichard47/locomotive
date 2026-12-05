import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { Request, RequestHandler } from "express";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { supabaseServer } from "../supabase.js";

const AUTH_COOKIE_NAME = "locomotive_auth";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const ADMIN_WALLET_ADDRESS =
  (process.env.ADMIN_WALLET_ADDRESS || "4LFaS625N8PjCC1zTyYEdrfvVrEHWTGuhe1dWxRhPcau").trim();
const AUTH_SESSION_SECRET = process.env.AUTH_SESSION_SECRET || "dev-insecure-auth-secret";

type SessionPayload = {
  walletAddress: string;
  isAdmin: boolean;
  expiresAt: number;
};

const sanitizeWalletAddress = (value?: string | null) =>
  (value ?? "").replace(/\s+/g, "").trim();

const toBase64Url = (value: Buffer | string) =>
  Buffer.from(value)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

const fromBase64Url = (value: string) => {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  return Buffer.from(padded, "base64");
};

const parseCookies = (request: Request) => {
  const header = request.headers.cookie || "";
  const cookies = new Map<string, string>();

  header.split(";").forEach((part) => {
    const [rawName, ...rest] = part.trim().split("=");
    if (!rawName || rest.length === 0) {
      return;
    }

    cookies.set(rawName, decodeURIComponent(rest.join("=")));
  });

  return cookies;
};

const createSessionToken = (payload: SessionPayload) => {
  const payloadValue = toBase64Url(JSON.stringify(payload));
  const signature = createHmac("sha256", AUTH_SESSION_SECRET).update(payloadValue).digest();
  return `${payloadValue}.${toBase64Url(signature)}`;
};

const verifySessionToken = (token: string): SessionPayload | null => {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }

  const [payloadValue, signatureValue] = parts;

  const expectedSignature = createHmac("sha256", AUTH_SESSION_SECRET).update(payloadValue).digest();
  const receivedSignature = fromBase64Url(signatureValue);

  if (expectedSignature.length !== receivedSignature.length) {
    return null;
  }

  if (!timingSafeEqual(expectedSignature, receivedSignature)) {
    return null;
  }

  const payload = JSON.parse(fromBase64Url(payloadValue).toString("utf8")) as SessionPayload;

  if (!payload.walletAddress || payload.expiresAt <= Date.now()) {
    return null;
  }

  return payload;
};

const createChallengeMessage = (walletAddress: string, nonce: string) =>
  [
    "Locomotive Wallet Authentication",
    `Wallet: ${walletAddress}`,
    `Nonce: ${nonce}`,
    "Sign this message to authenticate.",
  ].join("\n");

const getSessionFromRequest = (request: Request): SessionPayload | null => {
  const token = parseCookies(request).get(AUTH_COOKIE_NAME);
  if (!token) {
    return null;
  }

  return verifySessionToken(token);
};

export const requireAuthenticatedSession: RequestHandler = (req, res, next) => {
  const session = getSessionFromRequest(req);

  if (!session) {
    return res.status(401).json({ error: "Authentication required" });
  }

  res.locals.auth = session;
  next();
};

export const requireAdminSession: RequestHandler = (req, res, next) => {
  const session = getSessionFromRequest(req);

  if (!session) {
    return res.status(401).json({ error: "Authentication required" });
  }

  if (!session.isAdmin) {
    return res.status(403).json({ error: "Admin access required" });
  }

  res.locals.auth = session;
  next();
};

export const handleAuthChallenge: RequestHandler = async (req, res) => {

  const walletAddress = sanitizeWalletAddress(req.body?.walletAddress);

  if (!walletAddress) {
    return res.status(400).json({ error: "walletAddress is required" });
  }

  const nonce = randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();
  await supabaseServer.from("wallet_auth_challenges").delete().lt("expires_at", new Date().toISOString());
  const { error } = await supabaseServer.from("wallet_auth_challenges").insert({
    nonce,
    wallet_address: walletAddress,
    expires_at: expiresAt,
  });
  if (error) {
    console.error("Failed to save wallet auth challenge", error.message);
    return res.status(500).json({ error: "Unable to start wallet authentication" });
  }

  const message = createChallengeMessage(walletAddress, nonce);

  return res.status(200).json({ nonce, message, expiresInMs: CHALLENGE_TTL_MS });
};

export const handleAuthVerify: RequestHandler = async (req, res) => {

  const walletAddress = sanitizeWalletAddress(req.body?.walletAddress);
  const nonce = typeof req.body?.nonce === "string" ? req.body.nonce.trim() : "";
  const signatureBase64 = typeof req.body?.signature === "string" ? req.body.signature.trim() : "";

  if (!walletAddress || !nonce || !signatureBase64) {
    return res.status(400).json({ error: "walletAddress, nonce, and signature are required" });
  }

  const { data: challenge, error: challengeError } = await supabaseServer
    .from("wallet_auth_challenges")
    .select("wallet_address, expires_at")
    .eq("nonce", nonce)
    .maybeSingle();
  if (challengeError) {
    return res.status(500).json({ error: "Unable to verify wallet authentication" });
  }

  if (!challenge || new Date(challenge.expires_at).getTime() <= Date.now()) {
    if (challenge) await supabaseServer.from("wallet_auth_challenges").delete().eq("nonce", nonce);
    return res.status(401).json({ error: "Challenge expired or invalid" });
  }

  if (challenge.wallet_address !== walletAddress) {
    return res.status(401).json({ error: "Challenge does not match wallet" });
  }

  const message = createChallengeMessage(walletAddress, nonce);
  const messageBytes = new TextEncoder().encode(message);

  let signature: Uint8Array;
  let publicKey: Uint8Array;
  try {
    signature = new Uint8Array(Buffer.from(signatureBase64, "base64"));
    publicKey = bs58.decode(walletAddress);
  } catch {
    return res.status(400).json({ error: "Invalid signature payload" });
  }

  const isValidSignature = nacl.sign.detached.verify(messageBytes, signature, publicKey);

  if (!isValidSignature) {
    return res.status(401).json({ error: "Invalid wallet signature" });
  }

  // Atomic consume prevents the same signed challenge from creating multiple sessions.
  const { data: consumed, error: consumeError } = await supabaseServer
    .from("wallet_auth_challenges")
    .delete()
    .eq("nonce", nonce)
    .eq("wallet_address", walletAddress)
    .gt("expires_at", new Date().toISOString())
    .select("nonce")
    .maybeSingle();
  if (consumeError || !consumed) {
    return res.status(401).json({ error: "Challenge expired or already used" });
  }

  const isAdmin = walletAddress.toLowerCase() === ADMIN_WALLET_ADDRESS.toLowerCase();
  const session: SessionPayload = {
    walletAddress,
    isAdmin,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };

  res.cookie(AUTH_COOKIE_NAME, createSessionToken(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS,
  });

  return res.status(200).json({
    authenticated: true,
    walletAddress,
    isAdmin,
    expiresAt: session.expiresAt,
  });
};

export const handleAuthSession: RequestHandler = (req, res) => {
  const session = getSessionFromRequest(req);

  if (!session) {
    return res.status(200).json({
      authenticated: false,
      walletAddress: null,
      isAdmin: false,
    });
  }

  return res.status(200).json({
    authenticated: true,
    walletAddress: session.walletAddress,
    isAdmin: session.isAdmin,
    expiresAt: session.expiresAt,
  });
};

export const handleAuthLogout: RequestHandler = (_req, res) => {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });

  return res.status(200).json({ success: true });
};
