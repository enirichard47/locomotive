import { Link } from "react-router-dom";
import { MessageCircle } from "lucide-react";

interface SupportButtonProps {
  className?: string;
  variant?: "pill" | "icon";
}

/**
 * Link to the customer support chat. Rendered as a labeled pill button by
 * default, or an icon-only variant for compact nav placement.
 */
export default function SupportButton({ className = "", variant = "pill" }: SupportButtonProps) {
  if (variant === "icon") {
    return (
      <Link
        to="/support"
        className={`text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--primary))] transition-colors ${className}`}
        aria-label="Support chat"
      >
        <MessageCircle className="w-5 h-5" />
      </Link>
    );
  }

  return (
    <Link
      to="/support"
      className={`inline-flex items-center gap-2 px-5 py-2.5 bg-[hsl(var(--card))] border border-[hsl(var(--border))] text-[hsl(var(--foreground))] font-medium rounded-xl hover:border-[hsl(var(--primary))] hover:bg-[hsl(var(--primary))]/5 transition-all duration-300 shadow-sm ${className}`}
    >
      <MessageCircle className="w-4 h-4" />
      <span>Support</span>
    </Link>
  );
}
