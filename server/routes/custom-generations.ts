import { RequestHandler } from "express";
import { supabaseServer } from "../supabase.js";

const isMissingTableError = (error: { code?: string; message?: string } | null) =>
  Boolean(error && (error.code === "PGRST205" || /Could not find the table/i.test(error.message || "")));

type GenerationRow = {
  id: string;
  front_image_url: string;
  back_image_url: string;
  clothing_type: string;
  base_color: string;
  fit: string;
  branding_style: string;
  placement: string;
  design_prompt: string;
  price: number;
  order_id: string | null;
  created_at: string;
};

const GENERATION_COLUMNS =
  "id, front_image_url, back_image_url, clothing_type, base_color, fit, branding_style, placement, design_prompt, price, order_id, created_at";

const toCustomGeneration = (row: GenerationRow) => ({
  id: row.id,
  frontImageUrl: row.front_image_url,
  backImageUrl: row.back_image_url,
  clothingType: row.clothing_type,
  baseColor: row.base_color,
  fit: row.fit,
  brandingStyle: row.branding_style,
  placement: row.placement,
  designPrompt: row.design_prompt,
  price: Number(row.price),
  orderId: row.order_id,
  createdAt: row.created_at,
});

/**
 * Every one of a wallet's saved AI mockup generations, most recent first —
 * no pagination/cap by design, this is a personal design history, not a
 * high-volume feed. Admins get every wallet's generations (so the admin
 * "Custom Orders" page can show the full design behind each order), scoped
 * to a single order via ?orderId= when only one is needed.
 */
export const handleListCustomGenerations: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string; isAdmin?: boolean } | undefined;
  const walletAddress = auth?.walletAddress?.trim().toLowerCase() || "";
  const isAdmin = Boolean(auth?.isAdmin);
  const orderId = typeof req.query.orderId === "string" ? req.query.orderId : undefined;

  if (!walletAddress) {
    return res.status(401).json({ error: "Authentication required" });
  }

  let query = supabaseServer
    .from("custom_generations")
    .select(GENERATION_COLUMNS)
    .order("created_at", { ascending: false });

  if (!isAdmin) {
    query = query.eq("wallet_address", walletAddress);
  }

  if (orderId) {
    query = query.eq("order_id", orderId);
  }

  const { data, error } = await query;

  if (error) {
    if (isMissingTableError(error)) {
      return res.status(200).json({ generations: [] });
    }
    return res.status(500).json({ error: error.message });
  }

  return res.status(200).json({
    generations: (data || []).map((row) => toCustomGeneration(row as GenerationRow)),
  });
};

/**
 * A single saved generation, owned by the requesting wallet — used to
 * pre-fill the Kitchen page's form when a customer chooses "Tweak" on a
 * past design from their Dashboard.
 */
export const handleGetCustomGeneration: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string } | undefined;
  const walletAddress = auth?.walletAddress?.trim().toLowerCase() || "";
  const idParam = req.params.id;
  const id = Array.isArray(idParam) ? idParam[0] : idParam;

  if (!walletAddress) {
    return res.status(401).json({ error: "Authentication required" });
  }

  if (!id) {
    return res.status(400).json({ error: "id is required" });
  }

  const { data, error } = await supabaseServer
    .from("custom_generations")
    .select(GENERATION_COLUMNS)
    .eq("id", id)
    .eq("wallet_address", walletAddress)
    .maybeSingle();

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  if (!data) {
    return res.status(404).json({ error: "Generation not found" });
  }

  return res.status(200).json({ generation: toCustomGeneration(data as GenerationRow) });
};
