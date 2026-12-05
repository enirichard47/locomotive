import type { RequestHandler } from "express";
import { fetchDogemeatSession, isSuccessfulDogemeatPayment } from "./dogemeatpay.js";
import {
  getOrCreateMockupAccessState,
  markMockupAccessPaid,
  resolveDesignWhatsAppUrl,
  MOCKUP_TRIAL_LIMIT,
} from "../lib/mockup-access.js";

export const handleGetDesignAccessStatus: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string } | undefined;
  const walletAddress = auth?.walletAddress?.trim().toLowerCase() || "";

  if (!walletAddress) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const accessState = await getOrCreateMockupAccessState(walletAddress);
  if (!accessState) {
    return res.status(500).json({ error: "Unable to load mockup access state" });
  }

  return res.status(200).json({
    success: true,
    walletAddress: accessState.walletAddress,
    paid: accessState.mockupAccessPaid,
    trialsUsed: accessState.mockupTrialsUsed,
    remainingTrials: accessState.mockupAccessPaid ? null : Math.max(0, MOCKUP_TRIAL_LIMIT - accessState.mockupTrialsUsed),
    unlockPriceUsd: 3,
    whatsappUrl: accessState.mockupAccessPaid ? resolveDesignWhatsAppUrl() : null,
  });
};

export const handleConfirmDesignAccessPayment: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string } | undefined;
  const walletAddress = auth?.walletAddress?.trim().toLowerCase() || "";

  if (!walletAddress) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
  if (!sessionId) {
    return res.status(400).json({ error: "sessionId is required" });
  }

  const session = await fetchDogemeatSession(sessionId);
  if (!isSuccessfulDogemeatPayment(session)) {
    return res.status(409).json({ error: "Dogemeat session is not marked as paid yet." });
  }

  const sessionMetadata = session.metadata as Record<string, unknown> | undefined;
  const sessionWalletAddress = typeof sessionMetadata?.walletAddress === "string" ? sessionMetadata.walletAddress.trim().toLowerCase() : "";
  if (sessionWalletAddress && sessionWalletAddress !== walletAddress) {
    return res.status(403).json({ error: "Payment session does not belong to the authenticated wallet." });
  }

  const serviceType = typeof sessionMetadata?.service === "string" ? sessionMetadata.service.trim().toLowerCase() : "";
  if (serviceType && serviceType !== "design-unlock") {
    return res.status(400).json({ error: "This payment session is not a design unlock." });
  }

  const paidAccess = await markMockupAccessPaid(walletAddress);
  const whatsappUrl = resolveDesignWhatsAppUrl();

  return res.status(200).json({
    success: true,
    paid: true,
    walletAddress: paidAccess?.walletAddress || walletAddress,
    whatsappUrl,
  });
};
