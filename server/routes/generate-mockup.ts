import { RequestHandler } from "express";
import crypto from "node:crypto";
import { consumeMockupTrial } from "../lib/mockup-access.js";
import { supabaseServer } from "../supabase.js";

const MOCKUP_BUCKET = "custom-mockups";

interface MockupRequest {
  clothingType: string;
  baseColor: string;
  fit: string;
  brandingStyle: string;
  placement: string;
  designPrompt: string;
  price: number;
}

interface MockupResponse {
  success: boolean;
  mockups: {
    front: string;
    back: string;
  };
  generationId?: string;
  error?: string;
  paymentRequired?: boolean;
  remainingTrials?: number | null;
  unlockPriceUsd?: number;
  unlockMessage?: string;
}

export const handleGenerateMockup: RequestHandler = async (req, res) => {
  try {
    const auth = res.locals.auth as { walletAddress?: string } | undefined;
    const walletAddress = auth?.walletAddress?.trim().toLowerCase() || "";

    if (!walletAddress) {
      return res.status(401).json({
        success: false,
        mockups: { front: "", back: "" },
        error: "Authentication required",
      } satisfies MockupResponse);
    }

    const {
      clothingType,
      baseColor,
      fit,
      brandingStyle,
      placement,
      designPrompt,
      price,
    } = req.body as MockupRequest;

    console.log("Generate mockup request received:", {
      clothingType,
      baseColor,
      fit,
      brandingStyle,
      placement,
      designPrompt: typeof designPrompt === "string" ? designPrompt.substring(0, 50) : "",
    });

    if (!designPrompt) {
      return res.status(400).json({
        success: false,
        mockups: { front: "", back: "" },
        error: "Design prompt is required",
      });
    }

    const accessResult = await consumeMockupTrial(walletAddress);
    if (!accessResult) {
      return res.status(500).json({
        success: false,
        mockups: { front: "", back: "" },
        error: "Unable to load mockup access state",
      } satisfies MockupResponse);
    }

    if (!accessResult.allowed) {
      return res.status(402).json({
        success: false,
        mockups: { front: "", back: "" },
        paymentRequired: true,
        remainingTrials: 0,
        unlockPriceUsd: 3,
        unlockMessage:
          "Your 3 free trials are used. Pay $3 to unlock more design generations and get WhatsApp contact with the person in charge.",
        error: "Trial limit reached",
      } satisfies MockupResponse);
    }

    const apiKey = process.env.GROK_API_KEY;
    if (!apiKey) {
      console.error("GROK_API_KEY environment variable is not set");
      return res.status(500).json({
        success: false,
        mockups: { front: "", back: "" },
        error: "Image generation API not configured. Please set GROK_API_KEY environment variable.",
      });
    }

    const prompt = buildPrompt(
      clothingType,
      baseColor,
      fit,
      brandingStyle,
      placement,
      designPrompt,
    );

    const providerFrontUrl = await generateImage(`${prompt} - FRONT VIEW`, apiKey);
    const providerBackUrl = await generateImage(`${prompt} - BACK VIEW`, apiKey);

    // The provider's own URL isn't durable hosting — persist our own copy
    // immediately so this design survives regardless of that URL's lifetime.
    const frontImageUrl = await persistMockupImage(providerFrontUrl, walletAddress);
    const backImageUrl = await persistMockupImage(providerBackUrl, walletAddress);

    // Every successful generation is saved so the customer can come back to
    // it later (order it, tweak it, or just browse past designs) — not only
    // the one currently on screen.
    const { data: savedGeneration, error: saveError } = await supabaseServer
      .from("custom_generations")
      .insert({
        wallet_address: walletAddress,
        front_image_url: frontImageUrl,
        back_image_url: backImageUrl,
        clothing_type: clothingType,
        base_color: baseColor,
        fit,
        branding_style: brandingStyle,
        placement,
        design_prompt: designPrompt,
        price: Number.isFinite(Number(price)) ? Number(price) : 0,
      })
      .select("id")
      .single();

    if (saveError) {
      console.error("Failed to save custom generation", saveError);
    }

    res.json({
      success: true,
      mockups: {
        front: frontImageUrl,
        back: backImageUrl,
      },
      generationId: (savedGeneration as { id?: string } | null)?.id,
      remainingTrials: accessResult.remainingTrials,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to generate mockups";
    console.error("Mockup generation error:", error);
    res.status(500).json({
      success: false,
      mockups: { front: "", back: "" },
      error: message,
    });
  }
};

function buildPrompt(
  clothingType: string,
  baseColor: string,
  fit: string,
  brandingStyle: string,
  placement: string,
  designPrompt: string,
): string {
  return `Professional product mockup of a ${fit} fit ${clothingType} in ${baseColor} color. ${brandingStyle} branding style on the ${placement}. Design: ${designPrompt}. High quality, photorealistic, studio lighting, white background, professional product photography.`;
}

async function generateImage(prompt: string, apiKey: string): Promise<string> {
  try {
    console.log("Calling Grok API to generate image...");
    const response = await fetch("https://api.x.ai/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "grok-imagine-image",
        prompt,
        n: 1,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`Grok API error (${response.status}):`, errorText);
      throw new Error(`Grok API error (${response.status}): ${errorText || response.statusText}`);
    }

    const data = (await response.json()) as {
      data?: Array<{
        url?: string;
        b64_json?: string;
      }>;
    };

    const imageUrl = data.data?.[0]?.url;
    if (!imageUrl) {
      throw new Error("No image URL returned in Grok API response");
    }

    console.log("Image generation succeeded");
    return imageUrl;
  } catch (error) {
    console.error("Image generation error:", error);
    throw error;
  }
}

/**
 * Downloads a generated image from the provider's (temporary) URL and
 * re-hosts it in our own Storage bucket. Falls back to the provider URL on
 * any failure here — better to hand back a design that might not outlive
 * the provider's retention window than to fail the whole generation over a
 * storage hiccup.
 */
async function persistMockupImage(providerUrl: string, walletAddress: string): Promise<string> {
  try {
    const imageResponse = await fetch(providerUrl);
    if (!imageResponse.ok) {
      throw new Error(`Failed to download generated image (${imageResponse.status})`);
    }

    const contentType = imageResponse.headers.get("content-type") || "image/png";
    const extension = contentType.includes("webp") ? "webp" : contentType.includes("jpeg") ? "jpg" : "png";
    const buffer = Buffer.from(await imageResponse.arrayBuffer());
    const path = `${walletAddress}/${Date.now()}-${crypto.randomUUID()}.${extension}`;

    const { error: uploadError } = await supabaseServer.storage
      .from(MOCKUP_BUCKET)
      .upload(path, buffer, { contentType, upsert: false });

    if (uploadError) {
      console.error("Failed to persist generated mockup to storage, falling back to provider URL", uploadError);
      return providerUrl;
    }

    const { data } = supabaseServer.storage.from(MOCKUP_BUCKET).getPublicUrl(path);
    return data?.publicUrl || providerUrl;
  } catch (error) {
    console.error("Failed to persist generated mockup, falling back to provider URL", error);
    return providerUrl;
  }
}
