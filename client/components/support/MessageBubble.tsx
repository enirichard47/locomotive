import { useEffect, useState } from "react";
import { format } from "date-fns";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import type { SupportMessage, SupportSenderType } from "@shared/api";
import { getFreshSupportAttachmentUrl } from "@/lib/support";

interface MessageBubbleProps {
  message: SupportMessage;
  /** Whose window this bubble renders in — determines which side is "mine". */
  viewerType?: SupportSenderType;
}

export default function MessageBubble({ message, viewerType = "customer" }: MessageBubbleProps) {
  const isMine = message.senderType === viewerType;
  const [isLoadingImage, setIsLoadingImage] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Close on Escape, and stop the page from scrolling behind the overlay.
  useEffect(() => {
    if (!lightboxUrl) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLightboxUrl(null);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [lightboxUrl]);

  if (message.senderType === "system") {
    return (
      <div className="flex justify-center my-3">
        <div className="max-w-[85%] text-center">
          <span className="block text-[9px] font-bold uppercase tracking-widest text-[hsl(var(--muted-foreground))]/70 mb-1">
            Automated
          </span>
          <p className="text-xs text-[hsl(var(--muted-foreground))] italic whitespace-pre-wrap break-words">
            {message.message}
          </p>
        </div>
      </div>
    );
  }

  const handleOpenAttachment = async () => {
    if (isLoadingImage) {
      return;
    }

    // The URL embedded in the message is only valid for a short window and
    // may have expired by the time this is clicked (an idle tab, an old
    // message scrolled back to) — fetch a fresh one instead of reusing it.
    setIsLoadingImage(true);
    try {
      const freshUrl = await getFreshSupportAttachmentUrl(message.id);
      setLightboxUrl(freshUrl);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load image");
    } finally {
      setIsLoadingImage(false);
    }
  };

  return (
    <>
      <div className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
        <div
          className={`max-w-[80%] sm:max-w-[65%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
            isMine
              ? "bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] rounded-br-sm"
              : "bg-[hsl(var(--muted))] text-[hsl(var(--foreground))] rounded-bl-sm"
          }`}
        >
          {message.attachmentUrl && (
            <button
              type="button"
              onClick={() => void handleOpenAttachment()}
              disabled={isLoadingImage}
              className={`relative block w-full ${message.message ? "mb-2" : ""}`}
              aria-label="View image"
            >
              <img
                src={message.attachmentUrl}
                alt="Attachment"
                className="rounded-lg max-h-64 w-full object-cover border border-black/5"
              />
              {isLoadingImage && (
                <div className="absolute inset-0 bg-black/30 rounded-lg flex items-center justify-center">
                  <Loader2 className="w-5 h-5 text-white animate-spin" />
                </div>
              )}
            </button>
          )}
          {message.message && <p className="whitespace-pre-wrap break-words">{message.message}</p>}
          <div
            className={`mt-1 text-[10px] ${
              isMine ? "text-[hsl(var(--primary-foreground))]/70" : "text-[hsl(var(--muted-foreground))]"
            }`}
          >
            {format(new Date(message.createdAt), "MMM d, h:mm a")}
          </div>
        </div>
      </div>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 sm:top-6 sm:right-6 text-white/80 hover:text-white p-2 rounded-full hover:bg-white/10 transition-colors"
            aria-label="Close image"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxUrl}
            alt="Attachment"
            className="max-w-full max-h-full rounded-lg object-contain shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}
