import { useState, useRef, useEffect } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { ArrowRight, Zap, AlertCircle, ShoppingBag, Palette } from "lucide-react";
import Header from "@/components/Header";
import { useWallet } from "@/contexts/WalletContext";
import Footer from "@/components/Footer";
import { CustomGeneration, GenerateMockupResponse } from "@shared/api";
import { apiFetch } from "@/lib/storefront";

export default function CustomMade() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isConnected, walletAddress, isSessionReady } = useWallet();
  const [clothingType, setClothingType] = useState("t-shirt");
  const [baseColor, setBaseColor] = useState("#000000");
  const [fit, setFit] = useState("medium");
  const [brandingStyle, setBrandingStyle] = useState("typography");
  const [placement, setPlacement] = useState("front");
  const [designPrompt, setDesignPrompt] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [mockupGenerated, setMockupGenerated] = useState(false);
  const [frontImage, setFrontImage] = useState<string | null>(null);
  const [backImage, setBackImage] = useState<string | null>(null);
  // Id of the saved custom_generations row for whatever is currently shown —
  // set after a fresh generation, or when loading a past design from the
  // Dashboard's "Tweak" action. Sent along at checkout so the payment
  // webhook can mark that saved design as purchased.
  const [generationId, setGenerationId] = useState<string | null>(null);
  const skipNextAutoRegenRef = useRef(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [mockupTrialsRemaining, setMockupTrialsRemaining] = useState<number | null>(3);
  const [mockupAccessPaid, setMockupAccessPaid] = useState(false);
  const [isUnlockingAccess, setIsUnlockingAccess] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const colorInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);

  const presetColors = [
    { name: "black", hex: "#000000" },
    { name: "white", hex: "#FFFFFF" },
    { name: "navy", hex: "#001F3F" },
    { name: "gray", hex: "#808080" },
    { name: "cream", hex: "#FFFDD0" },
    { name: "olive", hex: "#808000" },
  ];

  const getDisplayColorLabel = (value: string) => {
    const val = (value || "").toLowerCase();
    const found = presetColors.find((c) => c.hex.toLowerCase() === val || c.name.toLowerCase() === val);
    if (found) return found.name;
    return value || "";
  };

  const activePreviewImage = placement === "back" ? backImage : frontImage;
  const isTrialLimitReached = !mockupAccessPaid && mockupTrialsRemaining === 0;

  // Silhouette options with USD prices (use only dollar values)
  const silhouetteOptions: { key: string; label: string; price: number }[] = [
    { key: "cap", label: "Cap", price: 22 },
    { key: "t-shirt", label: "T-Shirt", price: 28 },
    { key: "armless", label: "Armless", price: 24 },
    { key: "sweatshirt", label: "Sweatshirt", price: 30 },
    { key: "joggers", label: "Joggers", price: 30 },
    { key: "leather-2-piece", label: "Leather 2 Piece", price: 68 },
    { key: "short", label: "Short", price: 22 },
    { key: "jeans-jacket", label: "Jeans & Jacket", price: 52 },
    { key: "track-2-piece", label: "Track 2 Piece", price: 60 },
    { key: "windbreaker", label: "Windbreaker", price: 35 },
    { key: "headwarmer", label: "Headwarmer", price: 15 },
  ];

  const placementOptionsBySilhouette: Record<string, { key: string; label: string }[]> = {
    cap: [{ key: "front", label: "Front" }],
    "t-shirt": [
      { key: "front", label: "Front" },
      { key: "back", label: "Back" },
      { key: "sleeve", label: "Sleeve" },
      { key: "full-print", label: "Full Print" },
    ],
    armless: [
      { key: "front", label: "Front" },
      { key: "back", label: "Back" },
      { key: "full-print", label: "Full Print" },
    ],
    sweatshirt: [
      { key: "front", label: "Front" },
      { key: "back", label: "Back" },
      { key: "sleeve", label: "Sleeve" },
      { key: "full-print", label: "Full Print" },
    ],
    joggers: [
      { key: "front", label: "Front" },
      { key: "back", label: "Back" },
      { key: "left-leg", label: "Left Leg" },
      { key: "right-leg", label: "Right Leg" },
      { key: "full-print", label: "Full Print" },
    ],
    "leather-2-piece": [
      { key: "front", label: "Front" },
      { key: "back", label: "Back" },
      { key: "sleeve", label: "Sleeve" },
      { key: "full-print", label: "Full Print" },
    ],
    short: [
      { key: "front", label: "Front" },
      { key: "back", label: "Back" },
      { key: "leg", label: "Leg" },
      { key: "full-print", label: "Full Print" },
    ],
    "jeans-jacket": [
      { key: "front", label: "Front" },
      { key: "back", label: "Back" },
      { key: "sleeve", label: "Sleeve" },
      { key: "full-print", label: "Full Print" },
    ],
    "track-2-piece": [
      { key: "front", label: "Front" },
      { key: "back", label: "Back" },
      { key: "sleeve", label: "Sleeve" },
      { key: "full-print", label: "Full Print" },
    ],
    windbreaker: [
      { key: "front", label: "Front" },
      { key: "back", label: "Back" },
      { key: "sleeve", label: "Sleeve" },
      { key: "full-print", label: "Full Print" },
    ],
    headwarmer: [{ key: "front", label: "Front" }],
  };

  const placementOptions = placementOptionsBySilhouette[clothingType] || placementOptionsBySilhouette["t-shirt"];

  const selectedOption = silhouetteOptions.find((s) => s.key === clothingType);
  const selectedPrice = selectedOption ? selectedOption.price : 28;
  const minPrice = Math.min(...silhouetteOptions.map((o) => o.price));
  // clothingType itself stays the internal hyphenated key (used for
  // placement lookups and the active-button comparison below) — this is the
  // human-readable form for anywhere it's shown to a person or sent into an
  // AI prompt (image generation, order item name, page heading), so a
  // multi-word silhouette like "Track 2 Piece" never leaks as a raw slug.
  const clothingTypeLabel = selectedOption?.label || clothingType;

  const getPlacementPromptLabel = (value: string) => {
    const currentPlacement = placementOptions.find((option) => option.key === value);
    if (currentPlacement) {
      return currentPlacement.label.toLowerCase();
    }

    switch (value) {
      case "full-print":
        return "full garment print";
      case "left-leg":
        return "left leg";
      case "right-leg":
        return "right leg";
      case "leg":
        return "leg";
      case "front":
        return "front panel";
      case "back":
        return "back panel";
      case "sleeve":
        return "sleeve print";
      default:
        return value;
    }
  };

  const buildFallbackDesignPrompt = () =>
    `Create a ${fit} ${clothingTypeLabel} with ${brandingStyle} branding on the ${getPlacementPromptLabel(placement)}, using a ${baseColor} base color.`;

  const getEffectiveDesignPrompt = () => designPrompt.trim() || buildFallbackDesignPrompt();

  useEffect(() => {
    if (!placementOptions.some((option) => option.key === placement)) {
      setPlacement(placementOptions[0]?.key || "front");
    }
  }, [clothingType, placement, placementOptions]);

  const ensureAuthenticatedSession = async () => {
    const response = await apiFetch("/api/auth/session", {
      credentials: "include",
    });

    if (!response.ok) {
      return false;
    }

    const payload = (await response.json().catch(() => null)) as { authenticated?: boolean } | null;
    return Boolean(payload?.authenticated);
  };

  const generateMockup = async (opts?: { silent?: boolean }) => {
    if (!isConnected) {
      if (!opts?.silent) toast.error("Please connect your wallet to generate mockups");
      return;
    }

    if (!isSessionReady) {
      if (!opts?.silent) {
        setGenerationError("Waiting for your wallet session to load. Please try again in a moment.");
      }
      return;
    }

    const hasSession = await ensureAuthenticatedSession();
    if (!hasSession) {
      setGenerationError("Authentication required. Reconnect your wallet, then try Materialize again.");
      return;
    }

    setIsGenerating(true);
    setGenerationError(null);
    setUnlockError(null);

    const promptText = getEffectiveDesignPrompt();

    try {
      const response = await apiFetch("/api/generate-mockup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          clothingType: clothingTypeLabel,
          baseColor,
          fit,
          brandingStyle,
          placement,
          designPrompt: promptText,
          price: selectedPrice,
        }),
      });

      if (!response.ok) {
        const errorPayload = (await response
          .json()
          .catch(() => null)) as GenerateMockupResponse | null;
        if (response.status === 402 || errorPayload?.paymentRequired) {
          setMockupAccessPaid(false);
          setMockupTrialsRemaining(0);
          setMockupGenerated(false);
          setGenerationError(errorPayload?.unlockMessage || errorPayload?.error || "Your 3 free trials are used. Pay $3 to unlock more design generations.");
          return;
        }
        throw new Error(
          errorPayload?.error || "Failed to generate mockups"
        );
      }

      const data: GenerateMockupResponse = await response.json();

      if (!data.success) {
        throw new Error(
          data.error || "Failed to generate mockups"
        );
      }

      setFrontImage(data.mockups.front);
      setBackImage(data.mockups.back);
      setGenerationId(data.generationId || null);
      setMockupGenerated(true);
      if (typeof data.remainingTrials === "number") {
        setMockupTrialsRemaining(data.remainingTrials);
      }
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : "Failed to generate mockups. Please try again.";
      setGenerationError(errorMessage);
      console.error("Generation error:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleUnlockDesignAccess = async () => {
    if (!isConnected) {
      toast.error("Please connect your wallet to continue");
      return;
    }

    setIsUnlockingAccess(true);
    setUnlockError(null);

    try {
      const unlockId = `unlock-${crypto.randomUUID().replace(/-/g, "").slice(0, 18)}`;
      const response = await apiFetch("/api/payments/dogemeatpay/session", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          amount: 3,
          currency: "USD",
          productName: "Design Access Unlock",
          idempotencyKey: unlockId,
          redirectUrl: `${window.location.origin}/payment/return?payment=success&service=design-unlock&unlockId=${encodeURIComponent(unlockId)}`,
          metadata: {
            unlockId,
            walletAddress: walletAddress ?? "",
            service: "design-unlock",
            productName: "Design Access Unlock",
            unlockPriceUsd: 3,
          },
        }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || "Failed to start design access payment.");
      }

      const session = (await response.json()) as { checkoutUrl?: string; sessionId?: string };
      if (!session.checkoutUrl || !session.sessionId) {
        throw new Error("Design access payment did not return a checkout URL.");
      }

      const storedRaw = localStorage.getItem("design_unlock_sessions");
      const stored = storedRaw ? (JSON.parse(storedRaw) as Record<string, string>) : {};
      stored[unlockId] = session.sessionId;
      localStorage.setItem("design_unlock_sessions", JSON.stringify(stored));

      window.location.assign(session.checkoutUrl);
    } catch (error) {
      setUnlockError(error instanceof Error ? error.message : "Failed to start design access payment.");
    } finally {
      setIsUnlockingAccess(false);
    }
  };

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    if (isTrialLimitReached) {
      void handleUnlockDesignAccess();
      return;
    }

    void generateMockup();
  };

  // Auto-regenerate mockups when key options change after an initial generation
  const regenTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!mockupGenerated) return;
    // Skip the one firing caused by loading a saved design's settings all at
    // once (see the generationId loader below) — that's not the user tweaking
    // an option, it's just restoring what was already generated.
    if (skipNextAutoRegenRef.current) {
      skipNextAutoRegenRef.current = false;
      return;
    }
    // debounce quick option changes
    if (regenTimer.current) window.clearTimeout(regenTimer.current);
    // @ts-ignore -- window.setTimeout returns number
    regenTimer.current = window.setTimeout(() => {
      void generateMockup({ silent: true });
    }, 700) as unknown as number;

    return () => {
      if (regenTimer.current) window.clearTimeout(regenTimer.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placement, brandingStyle, clothingType, baseColor, fit]);

  // Loads a past design from the Dashboard's "Tweak" action
  // (/identity-engineering?generationId=...) — pre-fills every setting and
  // shows the already-generated images immediately, ready to adjust and
  // regenerate or buy as-is.
  useEffect(() => {
    const loadGenerationId = searchParams.get("generationId");
    if (!loadGenerationId) {
      return;
    }

    let mounted = true;

    (async () => {
      try {
        const response = await apiFetch(`/api/custom-generations/${encodeURIComponent(loadGenerationId)}`, {
          credentials: "include",
        });
        if (!response.ok) {
          throw new Error("Failed to load saved design");
        }
        const payload = (await response.json()) as { generation?: CustomGeneration };
        const generation = payload.generation;
        if (!generation || !mounted) {
          return;
        }

        const matchedSilhouette = silhouetteOptions.find((option) => option.label === generation.clothingType);

        skipNextAutoRegenRef.current = true;
        setClothingType(matchedSilhouette?.key || clothingType);
        setBaseColor(generation.baseColor);
        setFit(generation.fit);
        setBrandingStyle(generation.brandingStyle);
        setPlacement(generation.placement);
        setDesignPrompt(generation.designPrompt);
        setFrontImage(generation.frontImageUrl);
        setBackImage(generation.backImageUrl);
        setGenerationId(generation.id);
        setMockupGenerated(true);
      } catch (error) {
        if (mounted) {
          toast.error(error instanceof Error ? error.message : "Failed to load saved design");
        }
      }
    })();

    return () => {
      mounted = false;
    };
    // Only ever runs from the initial ?generationId= on load, not on every
    // searchParams change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let mounted = true;

    const loadDesignAccessStatus = async () => {
      if (!isConnected) {
        if (mounted) {
          setMockupTrialsRemaining(3);
          setMockupAccessPaid(false);
        }
        return;
      }

      try {
        const response = await apiFetch("/api/design-access/status", {
          credentials: "include",
        });

        if (!response.ok) {
          return;
        }

        const payload = (await response.json()) as {
          paid?: boolean;
          remainingTrials?: number | null;
          unlockPriceUsd?: number;
          whatsappUrl?: string | null;
        };

        if (!mounted) {
          return;
        }

        setMockupAccessPaid(Boolean(payload.paid));
        setMockupTrialsRemaining(typeof payload.remainingTrials === "number" ? payload.remainingTrials : null);
      } catch {
        if (mounted) {
          setMockupTrialsRemaining((prev) => prev ?? 3);
        }
      }
    };

    void loadDesignAccessStatus();

    return () => {
      mounted = false;
    };
  }, [isConnected, walletAddress]);

  // Draw the generated image onto canvas to make saving via right-click harder.
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = previewContainerRef.current;
    if (!canvas || !activePreviewImage || !mockupGenerated) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = activePreviewImage;
    img.onload = () => {
      if (cancelled) return;
      const rect = container?.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = rect ? Math.max(1, Math.floor(rect.width)) : img.width;
      const h = rect ? Math.max(1, Math.floor(rect.height)) : img.height;

      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      // draw image covering the canvas similar to object-cover
      const imgRatio = img.width / img.height;
      const canvasRatio = w / h;
      let drawW = w;
      let drawH = h;
      let dx = 0;
      let dy = 0;

      if (imgRatio > canvasRatio) {
        // image wider -> crop sides
        drawH = h;
        drawW = img.width * (h / img.height);
        dx = -(drawW - w) / 2;
      } else {
        // image taller -> crop top/bottom
        drawW = w;
        drawH = img.height * (w / img.width);
        dy = -(drawH - h) / 2;
      }

      try {
        ctx.drawImage(img, dx, dy, drawW, drawH);
      } catch (err) {
        // if CORS prevents drawing, fall back to showing the image element by setting its src on an img tag
        console.warn("Could not draw mockup to canvas (CORS?):", err);
      }
    };

    img.onerror = (err) => {
      console.error("Failed to load preview image", err);
    };

    return () => {
      cancelled = true;
    };
  }, [activePreviewImage, mockupGenerated]);

  const handleCheckout = () => {
    if (!isConnected) {
      toast.error("Please connect your wallet to proceed to checkout");
      return;
    }

    // Navigate to checkout with custom design details
    const queryParams = new URLSearchParams({
      item: `Custom ${clothingTypeLabel}`,
      collection: "Custom Made",
      price: String(selectedPrice),
      icon: "👕",
      clothingType: clothingTypeLabel,
      baseColor,
      fit,
      brandingStyle,
      placement,
      designPrompt: designPrompt || "Custom design"
    });

    if (activePreviewImage) {
      queryParams.append("image", activePreviewImage);
    }

    if (generationId) {
      queryParams.append("generationId", generationId);
    }

    navigate(`/checkout?${queryParams.toString()}`);
  };

  return (
    <div className="min-h-screen bg-white text-black">
      <Header />

      <main>
        {/* Editorial Hero */}
        <section className="relative pt-40 pb-32 overflow-hidden bg-white">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col items-center">
              <motion.div
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
                className="text-center relative z-10"
              >
                <div className="inline-flex items-center gap-4 mb-12">
                  <div className="w-12 h-[1px] bg-green-600/30" />
                </div>
                
                <h1 className="font-serif text-5xl xs:text-6xl sm:text-[10vw] font-normal leading-[0.85] tracking-tighter uppercase text-black mb-16">
                  Identity <br />
                  <span className="italic text-green-600 font-light pr-4 whitespace-nowrap">Engineering</span>
                </h1>
                
                <div className="max-w-xl mx-auto border-l border-gray-300 pl-12 py-4 text-left mb-20">
                  <p className="text-xl sm:text-2xl text-gray-600 font-serif italic leading-relaxed">
                    "Bring your unique style to life with our custom design studio. Every stitch is made to tell your story."
                  </p>
                </div>
                
                <div className="flex flex-col sm:flex-row items-center justify-center gap-6 sm:gap-20">
                  <div className="text-center group">
                    <span className="block text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.28em] sm:tracking-[0.3em] text-gray-500 mb-1 sm:mb-2 group-hover:text-green-600 transition-colors">
                      Starting At
                    </span>
                    <span className="block font-serif text-3xl sm:text-5xl italic text-black tracking-tighter leading-none animate-pulse-slow">
                      ${minPrice}
                    </span>
                  </div>
                  <div className="hidden sm:block w-[1px] h-16 bg-gray-300 rotate-12" />
                  <div className="text-center group">
                    <span className="block text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.28em] sm:tracking-[0.3em] text-gray-500 mb-1 sm:mb-2 group-hover:text-green-600 transition-colors">
                      Precision
                    </span>
                    <span className="block font-serif text-3xl sm:text-5xl italic text-black tracking-tighter leading-none">
                      Elite
                    </span>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
          
          {/* Subtle background text */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none opacity-[0.02] whitespace-nowrap">
            <span className="text-[30vw] font-serif font-black uppercase italic tracking-tighter select-none">CUSTOM</span>
          </div>
        </section>

        <div className="container mx-auto px-4 sm:px-6 lg:px-8 pb-40">
          <div className="grid lg:grid-cols-12 gap-24 items-start">
            {/* Form Section */}
            <div className="lg:col-span-7 space-y-16">
              {generationError && (
                <motion.div 
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="p-6 bg-green-50/50 border border-green-100 rounded-sm flex gap-4"
                >
                  <AlertCircle className="w-5 h-5 text-green-600 flex-shrink-0" />
                  <div>
                    <h3 className="text-[10px] font-bold uppercase tracking-widest text-green-900 mb-1">Engineering Error</h3>
                    <p className="text-sm text-green-800/80 font-serif italic">{generationError}</p>
                  </div>
                </motion.div>
              )}

              {isTrialLimitReached && (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-6 border border-gray-200 rounded-sm bg-gray-50 space-y-4"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="font-serif text-2xl italic text-black">Trial limit reached</h3>
                      <p className="text-sm text-gray-600 mt-2 max-w-xl">
                        You have reached your limit of 3 free mockup generations. For <strong>$3</strong>, our team can work with you directly to help create and refine your design.
                      </p>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-gray-400 whitespace-nowrap">
                      ${3}.00 Unlock
                    </span>
                  </div>

                  {unlockError && (
                    <p className="text-sm text-green-700 font-serif italic">{unlockError}</p>
                  )}

                  <button
                    type="button"
                    onClick={handleUnlockDesignAccess}
                    disabled={isUnlockingAccess}
                    className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-3 bg-black text-white text-[10px] font-bold uppercase tracking-[0.35em] hover:bg-green-600 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isUnlockingAccess ? "Opening checkout..." : "Pay $3 to unlock"}
                  </button>
                </motion.div>
              )}

              {/* Trial-limit messaging appears below the generate button now */}

              <form onSubmit={handleGenerate} className="space-y-20">
                {/* Silhouette Selection */}
                <div className="space-y-8">
                  <div className="flex flex-wrap items-center gap-3 sm:gap-6">
                    <span className="shrink-0 whitespace-nowrap text-[10px] font-bold text-gray-500 tracking-[0.3em]">01</span>
                    <h2 className="min-w-0 font-serif text-xl sm:text-2xl text-black italic">Select Silhouette</h2>
                    <div className="flex-1 h-[1px] bg-gray-300" />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                    {silhouetteOptions.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setClothingType(opt.key)}
                        className={`py-4 px-5 border text-left transition-all duration-300 rounded-sm flex flex-col justify-between h-24 w-full group/btn ${
                          clothingType === opt.key
                            ? "bg-black text-white border-black shadow-md"
                            : "bg-transparent text-gray-500 border-gray-300 hover:border-black hover:text-black"
                        }`}
                      >
                        <span className="text-xs font-bold uppercase tracking-[0.15em] leading-tight block pr-2">
                          {opt.label}
                        </span>
                        <div className="flex items-center gap-1.5 mt-2">
                          <span className={`text-[11px] font-mono tracking-widest font-bold transition-colors ${
                            clothingType === opt.key
                              ? "text-green-400"
                              : "text-gray-400 group-hover/btn:text-[hsl(var(--primary))]"
                          }`}>
                            ${opt.price}.00
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Color and Fit */}
                <div className="grid md:grid-cols-2 gap-16">
                  <div className="space-y-8">
                    <div className="flex flex-wrap items-center gap-3 sm:gap-6">
                      <span className="shrink-0 whitespace-nowrap text-[10px] font-bold text-gray-500 tracking-[0.3em]">02</span>
                      <h2 className="min-w-0 font-serif text-xl sm:text-2xl text-black italic">Base Color</h2>
                    </div>
                    <div className="flex flex-wrap gap-4">
                      {[
                        { name: "black", hex: "#000000" },
                        { name: "white", hex: "#FFFFFF" },
                        { name: "navy", hex: "#001F3F" },
                        { name: "gray", hex: "#808080" },
                        { name: "cream", hex: "#FFFDD0" },
                        { name: "olive", hex: "#808000" },
                      ].map((color) => (
                        <button
                          key={color.hex}
                          type="button"
                          onClick={() => setBaseColor(color.hex)}
                          title={color.name}
                          className={`w-10 h-10 rounded-full border-2 p-0.5 transition-all duration-500 ${
                            baseColor === color.hex ? "border-black scale-110 shadow-lg" : "border-gray-200 hover:border-gray-400"
                          }`}
                        >
                          <div className="w-full h-full rounded-full" style={{ backgroundColor: color.hex }} />
                        </button>
                      ))}
                    </div>
                    <div className="flex items-start gap-4 mt-4">
                      <div className="relative flex flex-col items-center">
                        <input
                          ref={colorInputRef}
                          type="color"
                          value={/^#([0-9A-F]{3}|[0-9A-F]{6})$/i.test(baseColor) ? baseColor : "#000000"}
                          onChange={(e) => setBaseColor(e.target.value)}
                          className="absolute inset-0 w-full h-full opacity-0 rounded-full cursor-pointer"
                          aria-label="Open color picker"
                        />
                        <button
                          type="button"
                          className="w-10 h-10 p-0 rounded-full flex items-center justify-center bg-[hsl(var(--primary))] text-white hover:opacity-95 shadow-sm border border-[hsl(var(--primary))]/20 pointer-events-none"
                          aria-hidden
                        >
                          <Palette className="w-5 h-5" />
                        </button>
                        <span className="text-xs text-gray-500 mt-2">Pick color</span>
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-3">
                          <input
                            type="text"
                            value={getDisplayColorLabel(baseColor)}
                            onChange={(e) => setBaseColor(e.target.value)}
                            placeholder="Custom color (e.g., #1a1a1a or charcoal)"
                            className="flex-1 px-3 py-2 bg-transparent border-b border-gray-300 font-slab text-base placeholder:text-gray-400 focus:border-black focus:outline-none transition-colors"
                          />
                          <div className="flex items-center">
                            <span
                              className="w-8 h-8 rounded-sm border"
                              style={{ backgroundColor: /^#([0-9A-F]{3}|[0-9A-F]{6})$/i.test(baseColor) ? baseColor : "transparent" }}
                              aria-hidden
                            />
                          </div>
                          
                        </div>
                        <p className="text-xs text-gray-500 mt-2">
                          Tip: enter a hex code like <span className="font-mono">#1a1a1a</span>, an <span className="font-mono">rgb()</span> value, or a color name (e.g. "charcoal"). You can also use the color picker to choose any color.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-8">
                    <div className="flex flex-wrap items-center gap-3 sm:gap-6">
                      <span className="shrink-0 whitespace-nowrap text-[10px] font-bold text-gray-500 tracking-[0.3em]">03</span>
                      <h2 className="min-w-0 font-serif text-xl sm:text-2xl text-black italic">Choose Fit</h2>
                    </div>
                    <div className="flex gap-4 flex-wrap">
                      {["small", "medium", "large", "xl", "xxl", "oversized"].map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setFit(f)}
                          className={`flex-1 min-w-[90px] py-4 border text-[10px] font-bold uppercase tracking-[0.2em] transition-all duration-500 rounded-sm ${
                            fit === f
                              ? "bg-black text-white border-black"
                              : "bg-transparent text-gray-500 border-gray-300 hover:border-black hover:text-black"
                          }`}
                        >
                          {f.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Branding Style and Placement */}
                <div className="grid md:grid-cols-2 gap-16">
                  <div className="space-y-8">
                    <div className="flex flex-wrap items-center gap-3 sm:gap-6">
                      <span className="shrink-0 whitespace-nowrap text-[10px] font-bold text-gray-500 tracking-[0.3em]">04</span>
                      <h2 className="min-w-0 font-serif text-xl sm:text-2xl text-black italic">Branding Style</h2>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      {["typography", "graphic"].map((style) => (
                        <button
                          key={style}
                          type="button"
                          onClick={() => setBrandingStyle(style)}
                          className={`py-4 border text-[10px] font-bold uppercase tracking-[0.2em] transition-all duration-500 rounded-sm ${
                            brandingStyle === style
                              ? "bg-black text-white border-black"
                              : "bg-transparent text-gray-500 border-gray-300 hover:border-black hover:text-black"
                          }`}
                        >
                          {style}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-8">
                    <div className="flex flex-wrap items-center gap-3 sm:gap-6">
                      <span className="shrink-0 whitespace-nowrap text-[10px] font-bold text-gray-500 tracking-[0.3em]">05</span>
                      <h2 className="min-w-0 font-serif text-xl sm:text-2xl text-black italic">Graphic Placement</h2>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      {placementOptions.map((option) => (
                        <button
                          key={option.key}
                          type="button"
                          onClick={() => setPlacement(option.key)}
                          className={`py-4 border text-[10px] font-bold uppercase tracking-[0.2em] transition-all duration-500 rounded-sm ${
                            placement === option.key
                              ? "bg-black text-white border-black"
                              : "bg-transparent text-gray-500 border-gray-300 hover:border-black hover:text-black"
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Design Prompt */}
                <div className="space-y-8">
                  <div className="flex flex-wrap items-center gap-3 sm:gap-6">
                    <span className="shrink-0 whitespace-nowrap text-[10px] font-bold text-gray-500 tracking-[0.3em]">06</span>
                    <h2 className="min-w-0 font-serif text-xl sm:text-2xl text-black italic">Design Vision</h2>
                    <div className="flex-1 h-[1px] bg-gray-300" />
                  </div>
                  <div className="relative group">
                    <textarea
                      value={designPrompt}
                      onChange={(e) => setDesignPrompt(e.target.value)}
                      placeholder="Describe your architectural vision... (e.g., 'Minimalist futuristic typography, industrial textures, monochrome palette')"
                      className="w-full px-8 py-10 bg-gray-50 border border-gray-300 rounded-sm font-serif text-xl italic text-black placeholder:text-gray-500 focus:ring-1 focus:ring-black/5 transition-all resize-none min-h-[200px]"
                    />
                    <div className="absolute bottom-6 right-8">
                      <span className="text-[9px] font-bold uppercase tracking-widest text-gray-500">Prompt Engineering</span>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isGenerating || isTrialLimitReached}
                  className="w-full py-6 font-bold text-[11px] uppercase tracking-[0.5em] bg-black border border-black text-white hover:bg-[hsl(var(--primary))] hover:border-[hsl(var(--primary))] transition-all duration-500 relative overflow-hidden flex items-center justify-center gap-4 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isTrialLimitReached ? "Unlock $3 to Continue" : isGenerating ? "Materializing..." : "Materialize Design"}
                </button>
                {!mockupAccessPaid && mockupTrialsRemaining !== null && (
                  <p className="text-[10px] font-bold uppercase tracking-[0.35em] text-gray-400 text-center">
                    {mockupTrialsRemaining > 0 ? `${mockupTrialsRemaining} trial${mockupTrialsRemaining === 1 ? "" : "s"} left` : "Trial limit reached"}
                  </p>
                )}

                {isTrialLimitReached && (
                  <div className="mt-4 text-center text-sm text-gray-700 space-y-3">
                    <p>
                      You have reached your limit of 3 free mockup generations. For <strong>$3</strong>, our team can work with you directly to help create and refine your design.
                    </p>
                    {unlockError && <p className="text-sm text-emerald-700">{unlockError}</p>}
                    <div className="flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={handleUnlockDesignAccess}
                        disabled={isUnlockingAccess}
                        className="inline-flex items-center justify-center px-4 py-2 bg-black text-white text-xs font-bold uppercase tracking-[0.35em] hover:bg-green-600 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {isUnlockingAccess ? "Opening checkout..." : "Pay $3 to unlock"}
                      </button>
                    </div>
                  </div>
                )}
              </form>
            </div>

            {/* Preview Section */}
            <div className="lg:col-span-5 lg:sticky lg:top-40">
              <div className="space-y-12">
                <div className="flex justify-between items-end">
                  <h2 className="font-serif text-4xl text-black italic">Your Custom Design</h2>
                  <span className="text-[10px] font-bold uppercase tracking-[0.4em] text-gray-500">Preview 001</span>
                </div>

                <div className="relative aspect-[3/4] bg-gray-50 border border-gray-300 p-1 group overflow-hidden rounded-sm">
                  <div className="w-full h-full bg-white flex items-center justify-center relative overflow-hidden">
                      {!mockupGenerated ? (
                      <div className="text-center px-12 relative z-10">
                        <div className="w-12 h-[1px] bg-gray-300 mx-auto mb-10" />
                        <p className="font-serif text-2xl italic text-gray-500 mb-4 leading-relaxed">
                          Awaiting your <br /> design choice.
                        </p>
                        <Zap className="w-8 h-8 text-gray-400 mx-auto opacity-70" />
                      </div>
                    ) : (
                      <motion.div
                        initial={{ opacity: 0, scale: 1.03 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 1.2 }}
                        className="w-full h-full flex items-center justify-center"
                      >
                        <div
                          ref={previewContainerRef}
                          className="w-full h-full relative"
                          style={{ touchAction: "none" }}
                        >
                          {activePreviewImage && (
                            <img
                              src={activePreviewImage}
                              alt="Generated mockup preview"
                              className="absolute inset-0 w-full h-full object-cover"
                              draggable={false}
                              onContextMenu={(e) => e.preventDefault()}
                            />
                          )}
                          <canvas
                            ref={canvasRef}
                            className="absolute inset-0 w-full h-full object-cover"
                            onContextMenu={(e) => e.preventDefault()}
                            onDragStart={(e) => e.preventDefault()}
                            aria-hidden
                          />
                        </div>
                      </motion.div>
                    )}
                    
                    {/* Decorative Elements */}
                    <div className="absolute inset-0 border-[20px] border-white z-20 pointer-events-none" />
                    <div className="absolute top-10 left-10 text-[9px] font-bold uppercase tracking-widest text-black/10 z-20">Identity Eng.</div>
                    <div className="absolute bottom-10 right-10 text-[9px] font-bold uppercase tracking-widest text-black/10 z-20">Locomotive 001</div>
                  </div>
                </div>

                {mockupGenerated && (
                  <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="space-y-8"
                  >
                    <div className="flex justify-between items-end border-b border-gray-300 pb-8">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-green-600 block mb-2">Custom Release</span>
                        <h3 className="font-serif text-3xl text-black italic">Custom {clothingTypeLabel}</h3>
                      </div>
                      <div className="text-right">
                        <span className="font-serif text-4xl text-black tracking-tighter">${selectedPrice}.00</span>
                        <span className="block text-[10px] font-bold uppercase tracking-widest text-gray-500">Release Price</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-4">
                      <button
                        onClick={handleCheckout}
                        disabled={!isConnected}
                        className="w-full py-6 bg-black text-white text-[11px] font-bold uppercase tracking-[0.5em] hover:bg-green-600 transition-all duration-700 shadow-xl flex items-center justify-center gap-4 group"
                      >
                        Buy Now
                        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-2" />
                      </button>
                      
                      <button
                        onClick={() => setMockupGenerated(false)}
                        className="w-full py-4 border border-gray-300 text-[10px] font-bold uppercase tracking-[0.4em] text-gray-500 hover:text-black hover:border-black transition-all duration-500"
                        title="Keeps your current settings — tweak anything and generate again"
                      >
                        Tweak / Regenerate
                      </button>
                    </div>
                  </motion.div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
