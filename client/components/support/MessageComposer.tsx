import { useEffect, useRef, useState } from "react";
import { ImagePlus, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES,
  SUPPORT_ATTACHMENT_MAX_SIZE_BYTES,
  SUPPORT_MESSAGE_MAX_LENGTH,
} from "@/lib/support";

interface MessageComposerProps {
  onSend: (message: string) => Promise<void>;
  onSendAttachment?: (file: File, caption?: string) => Promise<void>;
  disabled?: boolean;
  placeholder?: string;
}

const MAX_ATTACHMENT_MB = SUPPORT_ATTACHMENT_MAX_SIZE_BYTES / (1024 * 1024);

export default function MessageComposer({ onSend, onSendAttachment, disabled, placeholder }: MessageComposerProps) {
  const [value, setValue] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (pendingPreviewUrl) {
        URL.revokeObjectURL(pendingPreviewUrl);
      }
    };
  }, [pendingPreviewUrl]);

  const trimmed = value.trim();
  const isOverLimit = trimmed.length > SUPPORT_MESSAGE_MAX_LENGTH;
  const canSend = (Boolean(trimmed) || Boolean(pendingFile)) && !isOverLimit && !isSending && !disabled;

  const clearPendingFile = () => {
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
    }
    setPendingFile(null);
    setPendingPreviewUrl(null);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ""; // allow re-selecting the same file later
    if (!file) {
      return;
    }

    if (!SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES.includes(file.type)) {
      toast.error("Unsupported image type. Use JPEG, PNG, WebP, or GIF.");
      return;
    }

    if (file.size > SUPPORT_ATTACHMENT_MAX_SIZE_BYTES) {
      toast.error(`Image must be ${MAX_ATTACHMENT_MB}MB or smaller.`);
      return;
    }

    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
    }
    setPendingFile(file);
    setPendingPreviewUrl(URL.createObjectURL(file));
  };

  const handleSend = async () => {
    if (!canSend) {
      return;
    }

    setIsSending(true);
    try {
      if (pendingFile && onSendAttachment) {
        await onSendAttachment(pendingFile, trimmed || undefined);
        clearPendingFile();
      } else {
        await onSend(trimmed);
      }
      setValue("");
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="border-t border-[hsl(var(--border))] p-3 sm:p-4 space-y-2">
      {pendingPreviewUrl && (
        <div className="relative inline-block">
          <img src={pendingPreviewUrl} alt="Selected attachment" className="h-20 w-20 rounded-lg object-cover border border-[hsl(var(--border))]" />
          <button
            type="button"
            onClick={clearPendingFile}
            disabled={isSending}
            className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-black text-white flex items-center justify-center hover:bg-black/80 disabled:opacity-50"
            aria-label="Remove attachment"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
      <div className="flex items-end gap-2">
        {onSendAttachment && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept={SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES.join(",")}
              onChange={handleFileChange}
              className="hidden"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="rounded-full shrink-0 h-11 w-11"
              disabled={disabled || isSending}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach an image"
            >
              <ImagePlus className="w-4 h-4" />
            </Button>
          </>
        )}
        <Textarea
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder || (pendingFile ? "Add a caption (optional)..." : "Type your message...")}
          disabled={disabled || isSending}
          rows={1}
          className="min-h-[44px] max-h-32 resize-none rounded-2xl"
        />
        <Button
          type="button"
          size="icon"
          className="rounded-full shrink-0 h-11 w-11"
          disabled={!canSend}
          onClick={() => void handleSend()}
          aria-label="Send message"
        >
          <Send className="w-4 h-4" />
        </Button>
      </div>
      {isOverLimit && (
        <p className="text-xs text-destructive">
          Message is too long ({trimmed.length}/{SUPPORT_MESSAGE_MAX_LENGTH} characters).
        </p>
      )}
    </div>
  );
}
