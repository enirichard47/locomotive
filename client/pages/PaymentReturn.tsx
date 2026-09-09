import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Check, Loader2, AlertCircle } from "lucide-react";
import ConnectWallet from "@/components/ConnectWallet";
import { useWallet } from "@/contexts/WalletContext";
import { apiFetch } from "@/lib/storefront";

export default function PaymentReturn() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isConnected } = useWallet();
  const lastSyncedOrderIdRef = useRef<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(true);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [requiresReconnect, setRequiresReconnect] = useState(false);
  const [syncAttemptKey, setSyncAttemptKey] = useState(0);
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null);
  const serviceType = searchParams.get("service") || "";
  const isDesignUnlock = serviceType === "design-unlock";
  const unlockId = searchParams.get("unlockId") || "";

  useEffect(() => {
    if (paymentConfirmed && isConnected && !isDesignUnlock) {
      navigate("/dashboard", { replace: true });
    }
  }, [isConnected, navigate, paymentConfirmed, isDesignUnlock]);

  useEffect(() => {
    if (!requiresReconnect || !isConnected) {
      return;
    }

    setRequiresReconnect(false);
    setErrorMessage(null);
    setIsSyncing(true);
    lastSyncedOrderIdRef.current = null;
    setSyncAttemptKey((prev) => prev + 1);
  }, [isConnected, requiresReconnect]);

  useEffect(() => {
    const paymentStatus = searchParams.get("payment");
    const orderId = searchParams.get("orderId") || "";

    if (paymentStatus !== "success") {
      setIsSyncing(false);
      setErrorMessage("Missing payment return details.");
      return;
    }

    const syncKey = isDesignUnlock ? unlockId : orderId;

    if (!syncKey) {
      setIsSyncing(false);
      setErrorMessage("Missing payment return details.");
      return;
    }

    if (lastSyncedOrderIdRef.current === syncKey) {
      return;
    }

    lastSyncedOrderIdRef.current = syncKey;

    let mounted = true;
    let retryTimer: number | null = null;
    let attempt = 0;
    const maxAttempts = 10;

    const scheduleRetry = () => {
      if (!mounted || attempt >= maxAttempts) {
        return;
      }

      const delay = Math.min(1500 * Math.max(1, attempt), 10000);
      retryTimer = window.setTimeout(() => {
        void syncPaidStatus();
      }, delay);
    };

    const syncPaidStatus = async () => {
      attempt += 1;
      setIsSyncing(true);
      setErrorMessage(null);
      setRequiresReconnect(false);

      if (isDesignUnlock) {
        try {
          const storedSessions = localStorage.getItem("design_unlock_sessions");
          const designUnlockSessions = storedSessions ? (JSON.parse(storedSessions) as Record<string, string>) : {};
          const sessionId = designUnlockSessions[unlockId] || "";

          const response = await apiFetch("/api/design-access/confirm-paid", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            credentials: "include",
            body: JSON.stringify({ sessionId, unlockId }),
          });

          if (!response.ok) {
            const payload = (await response.json().catch(() => ({}))) as Record<string, unknown> | string;
            let nextError: string;
            if (payload && typeof payload === "object" && "error" in payload && typeof (payload as any).error === "string") {
              nextError = (payload as any).error as string;
            } else if (typeof payload === "string") {
              nextError = payload;
            } else {
              nextError = response.statusText || "Request failed";
            }

            if (response.status === 401) {
              if (mounted) {
                setRequiresReconnect(true);
                setIsSyncing(false);
              }
              return;
            }

            if (/not marked as paid yet/i.test(nextError) && attempt < maxAttempts) {
              scheduleRetry();
              return;
            }

            if (mounted) {
              setErrorMessage(nextError);
              setIsSyncing(false);
            }
            return;
          }

          const payload = (await response.json()) as { whatsappUrl?: string | null };
          if (mounted) {
            setWhatsappUrl(payload.whatsappUrl || null);
            if (unlockId) {
              const storedSessions = localStorage.getItem("design_unlock_sessions");
              const designUnlockSessions = storedSessions ? (JSON.parse(storedSessions) as Record<string, string>) : {};
              delete designUnlockSessions[unlockId];
              localStorage.setItem("design_unlock_sessions", JSON.stringify(designUnlockSessions));
            }
            setIsSyncing(false);
            setPaymentConfirmed(true);
          }
          return;
        } catch (error) {
          if (!mounted) {
            return;
          }

          const nextError = error instanceof Error ? error.message : "Failed to confirm design access payment.";
          if (attempt < maxAttempts) {
            scheduleRetry();
            return;
          }

          setErrorMessage(nextError);
          setIsSyncing(false);
        }

        return;
      }

      try {
        const storedSessions = localStorage.getItem("checkout_payment_sessions");
        const paymentSessions = storedSessions ? (JSON.parse(storedSessions) as Record<string, string>) : {};
        const sessionId = paymentSessions[orderId] || "";

        const response = await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/confirm-paid`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({ sessionId }),
        });

        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as Record<string, unknown> | string;
          let nextError: string;
          if (payload && typeof payload === "object" && "error" in payload && typeof (payload as any).error === "string") {
            nextError = (payload as any).error as string;
          } else if (typeof payload === "string") {
            nextError = payload;
          } else if (payload && typeof payload === "object") {
            try {
              nextError = JSON.stringify(payload as Record<string, unknown>);
            } catch {
              nextError = response.statusText || "Request failed";
            }
          } else {
            nextError = response.statusText || "Request failed";
          }

          if (response.status === 401) {
            if (mounted) {
              setRequiresReconnect(true);
              setIsSyncing(false);
            }
            return;
          }

          if (/not marked as paid yet/i.test(nextError) && attempt < maxAttempts) {
            scheduleRetry();
            return;
          }

          if (mounted) {
            setErrorMessage(nextError);
            setIsSyncing(false);
          }
          return;
        }

        if (mounted) {
          setIsSyncing(false);
          setPaymentConfirmed(true);
          setRequiresReconnect(false);
        }
      } catch (error) {
        if (!mounted) {
          return;
        }

        const nextError = error instanceof Error ? error.message : "Failed to confirm payment status.";
        if (attempt < maxAttempts) {
          scheduleRetry();
          return;
        }

        setErrorMessage(nextError);
        setIsSyncing(false);
      }
    };

    syncPaidStatus();

    return () => {
      mounted = false;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [searchParams, syncAttemptKey, isDesignUnlock, unlockId]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[hsl(var(--background))] px-4">
      <div className="w-full max-w-lg rounded-2xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-8 text-center shadow-lg">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-[hsl(var(--primary)/0.12)]">
          {errorMessage ? <AlertCircle className="h-7 w-7 text-orange-500" /> : <Check className="h-7 w-7 text-green-500" />}
        </div>
        <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">
          {errorMessage ? "Payment received, syncing failed" : "Payment successful"}
        </h1>
        <p className="mt-3 text-sm text-[hsl(var(--muted-foreground))]">
          {requiresReconnect
            ? "Payment is confirmed. Reconnect your wallet to finish syncing your order."
            : errorMessage
            ? errorMessage
            : paymentConfirmed
              ? isDesignUnlock
                ? "Your $3 unlock is active. Use the WhatsApp button below to contact the person in charge."
                : isConnected
                  ? "Redirecting you to your dashboard."
                  : "Reconnect your wallet to continue to the dashboard."
              : isSyncing
                ? isDesignUnlock
                  ? "Finalizing your design access unlock."
                  : "Redirecting you to your dashboard after the order is confirmed."
                : isDesignUnlock
                  ? "Finalizing your design access unlock."
                  : "Finalizing your order now."}
        </p>

        {isSyncing && !errorMessage && !paymentConfirmed && (
          <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-[hsl(var(--border))] px-4 py-2 text-sm text-[hsl(var(--muted-foreground))]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Redirecting you back
          </div>
        )}

        {paymentConfirmed && isDesignUnlock && whatsappUrl && !errorMessage && (
          <div className="mt-6 space-y-4 text-left">
            <div className="rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--background))] p-4 text-sm text-[hsl(var(--muted-foreground))]">
              Your design access is unlocked. Tap the button below to message the person in charge on WhatsApp.
            </div>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex w-full items-center justify-center rounded-lg bg-green-600 px-5 py-3 text-sm font-semibold text-white"
            >
              Open WhatsApp
            </a>
          </div>
        )}

        {paymentConfirmed && isDesignUnlock && !whatsappUrl && !errorMessage && (
          <div className="mt-6 rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--background))] p-4 text-left text-sm text-[hsl(var(--muted-foreground))]">
            Payment is confirmed, but the WhatsApp link is not configured on the server yet. Set the design service WhatsApp number or URL in the server environment.
          </div>
        )}

        {paymentConfirmed && !isConnected && !errorMessage && !isDesignUnlock && (
          <div className="mt-6 space-y-4 text-left">
            <div className="rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--background))] p-4 text-sm text-[hsl(var(--muted-foreground))]">
              Your payment is confirmed, but your wallet session is not currently connected. Reconnect the same wallet to continue to your dashboard.
            </div>
            <ConnectWallet />
          </div>
        )}

        {requiresReconnect && !isConnected && !errorMessage && (
          <div className="mt-6 space-y-4 text-left">
            <div className="rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--background))] p-4 text-sm text-[hsl(var(--muted-foreground))]">
              Authentication is required to sync this payment return. Reconnect your wallet to continue.
            </div>
            <ConnectWallet />
          </div>
        )}

        {errorMessage && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 rounded-lg bg-[hsl(var(--primary))] px-5 py-3 text-sm font-semibold text-[hsl(var(--primary-foreground))]"
          >
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
