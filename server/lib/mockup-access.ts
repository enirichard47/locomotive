import { supabaseServer } from "../supabase.js";

export const MOCKUP_TRIAL_LIMIT = 3;

export type MockupAccessState = {
  walletAddress: string;
  mockupTrialsUsed: number;
  mockupAccessPaid: boolean;
  mockupAccessPaidAt: string | null;
};

const isMissingTableError = (error: { code?: string; message?: string } | null) =>
  Boolean(error && (error.code === "PGRST205" || /Could not find the table/i.test(error.message || "")));

const normalizeWalletAddress = (value: string) => value.trim().toLowerCase();

export const getOrCreateMockupAccessState = async (walletAddress: string): Promise<MockupAccessState | null> => {
  const normalizedWalletAddress = normalizeWalletAddress(walletAddress);

  const { data, error } = await supabaseServer
    .from("users_profile")
    .select("wallet_address, mockup_trials_used, mockup_access_paid, mockup_access_paid_at")
    .eq("wallet_address", normalizedWalletAddress)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return null;
    }

    throw new Error(`Failed to load mockup access state: ${error.message}`);
  }

  if (!data) {
    const { error: insertError } = await supabaseServer
      .from("users_profile")
      .upsert(
        {
          wallet_address: normalizedWalletAddress,
          mockup_trials_used: 0,
          mockup_access_paid: false,
          mockup_access_paid_at: null,
        },
        { onConflict: "wallet_address" },
      );

    if (insertError) {
      if (isMissingTableError(insertError)) {
        return null;
      }

      throw new Error(`Failed to create mockup access profile: ${insertError.message}`);
    }

    return {
      walletAddress: normalizedWalletAddress,
      mockupTrialsUsed: 0,
      mockupAccessPaid: false,
      mockupAccessPaidAt: null,
    };
  }

  return {
    walletAddress: normalizedWalletAddress,
    mockupTrialsUsed: Number(data.mockup_trials_used) || 0,
    mockupAccessPaid: Boolean(data.mockup_access_paid),
    mockupAccessPaidAt: data.mockup_access_paid_at || null,
  };
};

export const consumeMockupTrial = async (walletAddress: string) => {
  const accessState = await getOrCreateMockupAccessState(walletAddress);
  if (!accessState) {
    return null;
  }

  if (accessState.mockupAccessPaid) {
    return {
      accessState,
      allowed: true,
      remainingTrials: null as number | null,
    };
  }

  if (accessState.mockupTrialsUsed >= MOCKUP_TRIAL_LIMIT) {
    return {
      accessState,
      allowed: false,
      remainingTrials: 0,
    };
  }

  const nextTrialsUsed = accessState.mockupTrialsUsed + 1;
  const { error } = await supabaseServer
    .from("users_profile")
    .update({ mockup_trials_used: nextTrialsUsed })
    .eq("wallet_address", accessState.walletAddress);

  if (error) {
    throw new Error(`Failed to update mockup trial count: ${error.message}`);
  }

  return {
    accessState: {
      ...accessState,
      mockupTrialsUsed: nextTrialsUsed,
    },
    allowed: true,
    remainingTrials: Math.max(0, MOCKUP_TRIAL_LIMIT - nextTrialsUsed),
  };
};

export const markMockupAccessPaid = async (walletAddress: string) => {
  const normalizedWalletAddress = normalizeWalletAddress(walletAddress);
  const nowIso = new Date().toISOString();

  const { error } = await supabaseServer.from("users_profile").upsert(
    {
      wallet_address: normalizedWalletAddress,
      mockup_trials_used: 0,
      mockup_access_paid: true,
      mockup_access_paid_at: nowIso,
    },
    { onConflict: "wallet_address" },
  );

  if (error) {
    if (isMissingTableError(error)) {
      return null;
    }

    throw new Error(`Failed to mark mockup access as paid: ${error.message}`);
  }

  return {
    walletAddress: normalizedWalletAddress,
    mockupAccessPaid: true,
    mockupAccessPaidAt: nowIso,
  };
};

export const resolveDesignWhatsAppUrl = (message?: string) => {
  const rawUrl = (process.env.DESIGN_SERVICE_WHATSAPP_URL || "").trim();
  const rawNumber = (process.env.DESIGN_SERVICE_WHATSAPP_NUMBER || "").trim();
  const baseMessage = (message || process.env.DESIGN_SERVICE_WHATSAPP_MESSAGE || "Hi, I’ve paid for the design service unlock and need help with my custom design.").trim();
  const encodedMessage = encodeURIComponent(baseMessage);

  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.searchParams.has("text")) {
        parsed.searchParams.set("text", baseMessage);
      } else {
        parsed.searchParams.append("text", baseMessage);
      }
      return parsed.toString();
    } catch {
      return rawUrl;
    }
  }

  if (rawNumber) {
    const digitsOnly = rawNumber.replace(/\D+/g, "");
    if (digitsOnly) {
      return `https://wa.me/${digitsOnly}?text=${encodedMessage}`;
    }
  }

  return null;
};
