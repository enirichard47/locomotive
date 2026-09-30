import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Package,
  Clock,
  CheckCircle2,
  Truck,
  ArrowRight,
  AlertCircle,
  ShoppingBag,
  DollarSign,
  TrendingUp,
  X,
  MapPin,
  Mail,
  Phone,
  User,
  Download,
  Settings,
  Sparkles,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { useWallet } from "@/contexts/WalletContext";
import { getOrders, getCustomGenerations } from "../lib/storefront";
import type { StoreOrder, OrderStatus } from "../lib/storefront";
import type { CustomGeneration } from "@shared/api";
import { buildCheckoutUrl } from "@/lib/checkout";
import { getUserSettings } from "@/lib/user";
import {
  appendNotification,
  DELIVERY_STATUSES,
  STATUS_SNAPSHOT_KEY_PREFIX,
} from "@/lib/notifications";

const isImageSource = (value?: string) =>
  Boolean(
    value &&
      (value.startsWith("/") ||
        value.startsWith("http") ||
        value.startsWith("data:"))
  );

const getOrderDisplayImage = (image?: string, itemName?: string, collectionName?: string) => {
  if (!image || image === "custom-design-base64") {
    const nameLower = (itemName || "").toLowerCase();
    const collLower = (collectionName || "").toLowerCase();

    if (nameLower.includes("hate") || collLower.includes("hate")) {
      return "/hate.png";
    }
    if (nameLower.includes("manga") || collLower.includes("manga")) {
      return "/locomotive_logo.png";
    }
    return undefined;
  }
  return image;
};

const getOrderFallbackEmoji = (itemName?: string, collectionName?: string) => {
  const nameLower = (itemName || "").toLowerCase();
  const collLower = (collectionName || "").toLowerCase();

  if (nameLower.includes("cap") || nameLower.includes("hat")) {
    return "🧢";
  }
  if (nameLower.includes("t-shirt") || nameLower.includes("tee") || nameLower.includes("shirt")) {
    return "👕";
  }
  if (nameLower.includes("hoodie") || nameLower.includes("jacket") || nameLower.includes("sweater")) {
    return "🧥";
  }
  if (collLower.includes("custom")) {
    return "🎨";
  }
  return "👕";
};

const formatOrderDateTime = (value: string) =>
  new Date(value).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const getStatusLabel = (status: OrderStatus) => {
  switch (status) {
    case "pending":
      return "Payment pending";
    case "paid":
      return "Payment confirmed";
    case "processing":
      return "Preparing shipment";
    case "shipped":
      return "In transit";
    case "delivered":
      return "Delivered";
    case "cancelled":
      return "Cancelled";
    default:
      return status;
  }
};

const ORDER_PROGRESS_STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: "paid", label: "Payment" },
  { key: "delivered", label: "Delivered" },
];

const getOrderProgressIndex = (status: OrderStatus) => {
  switch (status) {
    case "paid":
    case "processing":
    case "shipped":
      return 0;
    case "delivered":
      return 1;
    default:
      return -1;
  }
};

export default function Dashboard() {
  const { walletAddress } = useWallet();
  const [searchParams, setSearchParams] = useSearchParams();
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [customGenerations, setCustomGenerations] = useState<CustomGeneration[]>([]);
  const [isLoadingGenerations, setIsLoadingGenerations] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<StoreOrder | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | OrderStatus>("all");
  const [sortBy, setSortBy] = useState<"newest" | "oldest">("newest");
  const [displayName, setDisplayName] = useState("");

  useEffect(() => {
    if (!walletAddress) {
      setDisplayName("");
      return;
    }

    const settings = getUserSettings(walletAddress);
    setDisplayName(settings.displayName.trim());
  }, [walletAddress]);

  useEffect(() => {
    let mounted = true;

    const loadOrders = async () => {
      if (!walletAddress) {
        if (mounted) {
          setOrders([]);
          setIsLoadingOrders(false);
        }
        return;
      }

      setIsLoadingOrders(true);
      setOrdersError(null);

      try {
        const rows = await getOrders(walletAddress);
        if (mounted) {
          setOrders(rows);
        }
      } catch (error) {
        if (mounted) {
          setOrders([]);
          setOrdersError(error instanceof Error ? error.message : "Failed to load orders.");
        }
      } finally {
        if (mounted) {
          setIsLoadingOrders(false);
        }
      }
    };

    loadOrders();

    return () => {
      mounted = false;
    };
  }, [walletAddress]);

  useEffect(() => {
    let mounted = true;

    const loadGenerations = async () => {
      if (!walletAddress) {
        if (mounted) {
          setCustomGenerations([]);
          setIsLoadingGenerations(false);
        }
        return;
      }

      setIsLoadingGenerations(true);

      try {
        const rows = await getCustomGenerations();
        if (mounted) {
          setCustomGenerations(rows);
        }
      } catch {
        if (mounted) {
          setCustomGenerations([]);
        }
      } finally {
        if (mounted) {
          setIsLoadingGenerations(false);
        }
      }
    };

    loadGenerations();

    return () => {
      mounted = false;
    };
  }, [walletAddress]);

  useEffect(() => {
    if (!walletAddress || isLoadingOrders) {
      return;
    }

    const settings = getUserSettings(walletAddress);
    const snapshotKey = `${STATUS_SNAPSHOT_KEY_PREFIX}${walletAddress.toLowerCase()}`;
    const currentSnapshot = Object.fromEntries(orders.map((order) => [order.id, order.status]));

    let previousSnapshot: Record<string, OrderStatus> | null = null;
    try {
      const raw = window.localStorage.getItem(snapshotKey);
      previousSnapshot = raw ? (JSON.parse(raw) as Record<string, OrderStatus>) : null;
    } catch {
      previousSnapshot = null;
    }

    if (!previousSnapshot) {
      window.localStorage.setItem(snapshotKey, JSON.stringify(currentSnapshot));
      return;
    }

    for (const order of orders) {
      const previousStatus = previousSnapshot[order.id];
      if (!previousStatus || previousStatus === order.status) {
        continue;
      }

      if (DELIVERY_STATUSES.includes(order.status)) {
        if (settings.deliveryAlerts) {
          toast.success(`Delivery update: ${order.itemName} is now ${order.status}.`);
          appendNotification(walletAddress, {
            id: crypto.randomUUID(),
            orderId: order.id,
            itemName: order.itemName,
            status: order.status,
            kind: "delivery",
            createdAt: new Date().toISOString(),
          });
        }
      } else if (settings.orderAlerts) {
        toast.message(`Order update: ${order.itemName} is now ${order.status}.`);
        appendNotification(walletAddress, {
          id: crypto.randomUUID(),
          orderId: order.id,
          itemName: order.itemName,
          status: order.status,
          kind: "order",
          createdAt: new Date().toISOString(),
        });
      }
    }

    window.localStorage.setItem(snapshotKey, JSON.stringify(currentSnapshot));
  }, [walletAddress, orders, isLoadingOrders]);

  useEffect(() => {
    const orderId = searchParams.get("order");
    if (!orderId || orders.length === 0) {
      return;
    }

    const matchedOrder = orders.find((order) => order.id === orderId);
    if (!matchedOrder) {
      return;
    }

    setSelectedOrder(matchedOrder);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("order");
      return next;
    }, { replace: true });
  }, [orders, searchParams, setSearchParams]);

  const totalSpent = useMemo(
    () => orders.reduce((sum, order) => sum + order.total, 0),
    [orders],
  );
  const inTransitCount = useMemo(
    () => orders.filter((o) => o.status === "shipped" || o.status === "processing").length,
    [orders],
  );

  const filteredOrders = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const byFilter = orders.filter((order) => {
      const matchesStatus = statusFilter === "all" || order.status === statusFilter;
      const matchesQuery =
        !query ||
        order.itemName.toLowerCase().includes(query) ||
        order.collectionName.toLowerCase().includes(query) ||
        order.id.toLowerCase().includes(query);

      return matchesStatus && matchesQuery;
    });

    return [...byFilter].sort((a, b) => {
      const timeA = +new Date(a.createdAt);
      const timeB = +new Date(b.createdAt);
      return sortBy === "newest" ? timeB - timeA : timeA - timeB;
    });
  }, [orders, searchQuery, sortBy, statusFilter]);

  const handleExportOrders = () => {
    if (filteredOrders.length === 0) {
      toast.error("No orders to export for the current filters.");
      return;
    }

    const csvRows = [
      ["Order ID", "Item", "Collection", "Status", "Quantity", "Unit Price", "Total", "Date"],
      ...filteredOrders.map((order) => [
        order.id,
        order.itemName,
        order.collectionName,
        order.status,
        order.quantity.toString(),
        order.unitPrice.toFixed(2),
        order.total.toFixed(2),
        new Date(order.createdAt).toISOString(),
      ]),
    ];

    const csvContent = csvRows
      .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `locomotive-orders-${Date.now()}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);

    toast.success("Orders CSV export started.");
  };

  const getStatusColor = (status: OrderStatus) => {
    switch (status) {
      case "delivered":
        return "text-green-500 bg-green-500/10";
      case "shipped":
        return "text-blue-500 bg-blue-500/10";
      case "processing":
      case "paid":
        return "text-yellow-500 bg-yellow-500/10";
      case "pending":
        return "text-orange-500 bg-orange-500/10";
      case "cancelled":
        return "text-green-500 bg-green-500/10";
      default:
        return "text-gray-500 bg-gray-500/10";
    }
  };

  const getStatusIcon = (status: OrderStatus) => {
    switch (status) {
      case "delivered":
        return <CheckCircle2 className="w-5 h-5" />;
      case "shipped":
        return <Truck className="w-5 h-5" />;
      case "processing":
      case "paid":
      case "pending":
        return <Clock className="w-5 h-5" />;
      case "cancelled":
        return <AlertCircle className="w-5 h-5" />;
      default:
        return <Package className="w-5 h-5" />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[hsl(var(--background))]">
      <Header />

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-12 pt-32">
        <div className="mb-12">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 bg-[hsl(var(--primary))]/10 rounded-2xl flex items-center justify-center text-[hsl(var(--primary))] shadow-sm border border-[hsl(var(--primary))]/20">
                <ShoppingBag className="w-7 h-7" />
              </div>
              <div>
                <h1 className="text-3xl md:text-4xl font-bold text-[hsl(var(--foreground))]">
                  Account Dashboard
                </h1>
                <p className="text-[hsl(var(--muted-foreground))] mt-1">
                  Welcome back, <span className="font-medium text-[hsl(var(--foreground))]">{displayName || `${walletAddress?.slice(0, 8)}...${walletAddress?.slice(-6)}`}</span>
                </p>
              </div>
            </div>
            <Link
              to="/settings"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[hsl(var(--card))] border border-[hsl(var(--border))] text-[hsl(var(--foreground))] font-medium rounded-xl hover:border-[hsl(var(--primary))] hover:bg-[hsl(var(--primary))]/5 transition-all duration-300 shadow-sm"
            >
              <Settings className="w-4 h-4" />
              <span className="hidden sm:inline">Settings</span>
            </Link>
          </div>
        </div>

        {/* Standard Stats Grid */}
        <div className="grid md:grid-cols-3 gap-6 mb-12">
          <div className="bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow group">
            <div className="flex items-center justify-between mb-4">
              <div className="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-500">
                <Package className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-[hsl(var(--muted-foreground))] uppercase tracking-wider">Total Orders</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold text-[hsl(var(--foreground))]">{orders.length}</span>
              <span className="text-xs text-[hsl(var(--muted-foreground))]">Lifetime</span>
            </div>
          </div>
          <div className="bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow group">
            <div className="flex items-center justify-between mb-4">
              <div className="w-10 h-10 rounded-xl bg-green-500/10 flex items-center justify-center text-green-500">
                <DollarSign className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-[hsl(var(--muted-foreground))] uppercase tracking-wider">Total Spent</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold text-[hsl(var(--foreground))]">${totalSpent.toFixed(2)}</span>
              <span className="text-xs text-[hsl(var(--muted-foreground))]">USD</span>
            </div>
          </div>
          <div className="bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow group">
            <div className="flex items-center justify-between mb-4">
              <div className="w-10 h-10 rounded-xl bg-purple-500/10 flex items-center justify-center text-purple-500">
                <Truck className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold text-[hsl(var(--muted-foreground))] uppercase tracking-wider">In Transit</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold text-[hsl(var(--foreground))]">{inTransitCount}</span>
              <span className="text-xs text-[hsl(var(--muted-foreground))]">Active</span>
            </div>
          </div>
        </div>

        {/* Your Designs — every AI mockup generated on the Kitchen page is
            saved automatically so it can be revisited here later. */}
        {(isLoadingGenerations || customGenerations.length > 0) && (
          <div className="space-y-6 mb-12">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[hsl(var(--primary))]/10 flex items-center justify-center text-[hsl(var(--primary))]">
                  <Sparkles className="w-5 h-5" />
                </div>
                <h2 className="text-2xl font-bold text-[hsl(var(--foreground))]">Your Designs</h2>
              </div>
              <Link
                to="/identity-engineering"
                className="inline-flex items-center gap-2 px-4 py-2.5 border border-[hsl(var(--border))] bg-[hsl(var(--card))] rounded-xl text-sm font-medium hover:border-[hsl(var(--primary))] transition-all"
              >
                <Wand2 className="w-4 h-4" />
                New Design
              </Link>
            </div>

            {isLoadingGenerations ? (
              <div className="bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-2xl p-8 text-center text-sm text-[hsl(var(--muted-foreground))]">
                Loading your saved designs...
              </div>
            ) : (
              <div className="flex gap-5 overflow-x-auto pb-2 -mx-1 px-1">
                {customGenerations.map((generation) => (
                  <div
                    key={generation.id}
                    className="shrink-0 w-64 bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-shadow"
                  >
                    <div className="relative aspect-[4/5] bg-[hsl(var(--muted))]">
                      <img
                        src={generation.frontImageUrl}
                        alt={generation.clothingType}
                        className="w-full h-full object-cover"
                      />
                      {generation.orderId && (
                        <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-green-600 text-white text-[9px] font-bold uppercase tracking-widest shadow">
                          Ordered
                        </span>
                      )}
                    </div>
                    <div className="p-4 space-y-3">
                      <div>
                        <p className="font-semibold text-[hsl(var(--foreground))] truncate">{generation.clothingType}</p>
                        <p className="text-xs text-[hsl(var(--muted-foreground))]">${generation.price.toFixed(0)}.00</p>
                      </div>
                      <div className="flex gap-2">
                        <Link
                          to={buildCheckoutUrl({
                            item: `Custom ${generation.clothingType}`,
                            collection: "Custom Made",
                            price: generation.price,
                            image: generation.frontImageUrl,
                            extraParams: { generationId: generation.id },
                          })}
                          className="flex-1 py-2 text-center rounded-lg bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] text-[10px] font-bold uppercase tracking-widest hover:opacity-90 transition-opacity"
                        >
                          Order This
                        </Link>
                        <Link
                          to={`/identity-engineering?generationId=${encodeURIComponent(generation.id)}`}
                          className="flex-1 py-2 text-center rounded-lg border border-[hsl(var(--border))] text-[10px] font-bold uppercase tracking-widest hover:border-[hsl(var(--primary))] transition-colors"
                        >
                          Tweak
                        </Link>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Orders List Section */}
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <h2 className="text-2xl font-bold text-[hsl(var(--foreground))]">Order History</h2>
            
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 md:flex-none">
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search orders..."
                  className="w-full md:w-64 rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-4 py-2.5 text-sm focus:ring-2 focus:ring-[hsl(var(--primary))]/20 focus:outline-none transition-all"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[hsl(var(--primary))]/20 transition-all"
              >
                <option value="all">All Statuses</option>
                <option value="paid">Paid</option>
                <option value="shipped">Shipped</option>
                <option value="delivered">Delivered</option>
              </select>
              <button
                onClick={handleExportOrders}
                className="inline-flex items-center gap-2 px-4 py-2.5 border border-[hsl(var(--border))] bg-[hsl(var(--card))] rounded-xl text-sm font-medium hover:border-[hsl(var(--primary))] transition-all"
              >
                <Download className="w-4 h-4" />
                <span>Export</span>
              </button>
            </div>
          </div>

          {isLoadingOrders ? (
            <div className="py-20 text-center bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-2xl">
              <div className="w-8 h-8 border-2 border-[hsl(var(--primary))] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
              <p className="text-[hsl(var(--muted-foreground))]">Loading your history...</p>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="py-20 text-center bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-2xl border-dashed">
              <Package className="w-12 h-12 text-[hsl(var(--muted-foreground))]/30 mx-auto mb-4" />
              <p className="text-[hsl(var(--muted-foreground))] text-lg font-medium">No orders found</p>
              <Link to="/merch-designs" className="text-[hsl(var(--primary))] font-medium hover:underline mt-2 inline-block">
                Browse our collections
              </Link>
            </div>
          ) : (
            <>
              <div className="md:hidden space-y-4">
                {filteredOrders.map((order) => (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => setSelectedOrder(order)}
                    className="w-full text-left bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-2xl p-4 shadow-sm hover:border-[hsl(var(--primary))] transition-all"
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-14 h-14 bg-[hsl(var(--muted))] rounded-xl flex items-center justify-center overflow-hidden border border-[hsl(var(--border))] flex-shrink-0">
                        {(() => {
                          const displayImage = getOrderDisplayImage(order.image, order.itemName, order.collectionName);
                          if (isImageSource(displayImage)) {
                            return <img src={displayImage} alt={order.itemName} className="w-full h-full object-cover" />;
                          }
                          return <span className="text-2xl">{getOrderFallbackEmoji(order.itemName, order.collectionName)}</span>;
                        })()}
                      </div>

                      <div className="min-w-0 flex-1 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-bold text-[hsl(var(--foreground))] truncate">{order.itemName}</p>
                            <p className="text-xs text-[hsl(var(--muted-foreground))] truncate">{order.collectionName}</p>
                          </div>
                          <ArrowRight className="w-4 h-4 text-[hsl(var(--muted-foreground))] flex-shrink-0 mt-0.5" />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${getStatusColor(order.status)}`}>
                            {getStatusIcon(order.status)}
                            {getStatusLabel(order.status)}
                          </div>
                          <span className="text-[10px] font-mono text-[hsl(var(--muted-foreground))] break-all">ID: {order.id}</span>
                        </div>

                        <div className="grid grid-cols-2 gap-3 text-sm">
                          <div className="rounded-xl bg-[hsl(var(--muted))]/40 border border-[hsl(var(--border))] p-3">
                            <p className="text-[10px] uppercase tracking-wider text-[hsl(var(--muted-foreground))] mb-1">Date</p>
                            <p className="text-[hsl(var(--foreground))] text-sm">{formatOrderDateTime(order.createdAt).split(",")[0]}</p>
                          </div>
                          <div className="rounded-xl bg-[hsl(var(--muted))]/40 border border-[hsl(var(--border))] p-3">
                            <p className="text-[10px] uppercase tracking-wider text-[hsl(var(--muted-foreground))] mb-1">Total</p>
                            <p className="text-[hsl(var(--foreground))] text-sm font-bold">${order.total.toFixed(2)}</p>
                          </div>
                        </div>

                        <p className="text-[10px] uppercase tracking-[0.2em] text-[hsl(var(--muted-foreground))]">Tap to view full order details</p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              <div className="hidden md:block bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-2xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[hsl(var(--muted))]/30 border-b border-[hsl(var(--border))]">
                      <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">Order</th>
                      <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">Date</th>
                      <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">Status</th>
                      <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))]">Total</th>
                      <th className="px-6 py-4 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[hsl(var(--border))]">
                    {filteredOrders.map((order) => (
                      <tr 
                        key={order.id}
                        onClick={() => setSelectedOrder(order)}
                        className="hover:bg-[hsl(var(--muted))]/10 transition-colors cursor-pointer group"
                      >
                        <td className="px-6 py-5">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 bg-[hsl(var(--muted))] rounded-lg flex items-center justify-center overflow-hidden border border-[hsl(var(--border))]">
                              {(() => {
                                const displayImage = getOrderDisplayImage(order.image, order.itemName, order.collectionName);
                                if (isImageSource(displayImage)) {
                                  return <img src={displayImage} alt={order.itemName} className="w-full h-full object-cover" />;
                                }
                                return <span className="text-2xl">{getOrderFallbackEmoji(order.itemName, order.collectionName)}</span>;
                              })()}
                            </div>
                            <div>
                              <p className="font-bold text-[hsl(var(--foreground))]">{order.itemName}</p>
                              <p className="text-xs text-[hsl(var(--muted-foreground))]">{order.collectionName}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-5">
                          <p className="text-sm text-[hsl(var(--foreground))]">{formatOrderDateTime(order.createdAt).split(",")[0]}</p>
                          <p className="text-[10px] font-mono text-[hsl(var(--muted-foreground))]">ID: {order.id}</p>
                        </td>
                        <td className="px-6 py-5">
                          <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${getStatusColor(order.status)}`}>
                            {getStatusIcon(order.status)}
                            {getStatusLabel(order.status)}
                          </div>
                        </td>
                        <td className="px-6 py-5">
                          <p className="font-bold text-[hsl(var(--foreground))]">${order.total.toFixed(2)}</p>
                          <p className="text-[10px] text-[hsl(var(--muted-foreground))]">Qty: {order.quantity}</p>
                        </td>
                        <td className="px-6 py-5 text-right">
                          <button className="p-2 rounded-lg hover:bg-[hsl(var(--muted))] text-[hsl(var(--muted-foreground))] group-hover:text-[hsl(var(--foreground))] transition-all">
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </div>
            </>
          )}
        </div>
      </main>

      {/* Premium Redesigned Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4"
          onClick={() => setSelectedOrder(null)}
        >
          <motion.div
            initial={{ opacity: 0, y: 30, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.98 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="bg-white border border-neutral-200/80 rounded-[2rem] max-w-3xl w-full max-h-[85vh] overflow-y-auto shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="sticky top-0 bg-white/90 backdrop-blur-md border-b border-neutral-100 px-8 py-6 flex items-center justify-between z-10">
              <div>
                <span className="text-[10px] uppercase font-bold tracking-[0.25em] text-neutral-400">Order Information</span>
                <h2 className="font-serif text-2xl text-neutral-850 font-normal leading-tight mt-0.5">
                  #{(selectedOrder.id || "").toUpperCase().replace("LTC-", "")}
                </h2>
              </div>
              <button
                onClick={() => setSelectedOrder(null)}
                className="p-2.5 rounded-full bg-neutral-50 hover:bg-neutral-100 border border-neutral-200/60 text-neutral-500 hover:text-neutral-800 transition-all duration-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-8 space-y-8">
              {/* Product Info Section */}
              <div className="flex flex-col sm:flex-row gap-6 items-start">
                <div className="w-28 h-28 bg-neutral-50 rounded-2xl border border-neutral-200/60 flex items-center justify-center overflow-hidden flex-shrink-0 relative group shadow-sm">
                  {(() => {
                    const displayImage = getOrderDisplayImage(selectedOrder.image, selectedOrder.itemName, selectedOrder.collectionName);
                    if (isImageSource(displayImage)) {
                      return (
                        <img 
                          src={displayImage} 
                          alt={selectedOrder.itemName} 
                          className="w-full h-full object-cover transition-transform duration-550 ease-out group-hover:scale-110" 
                        />
                      );
                    }
                    return (
                      <span className="text-4xl transition-transform duration-300 group-hover:scale-110 select-none">
                        {getOrderFallbackEmoji(selectedOrder.itemName, selectedOrder.collectionName)}
                      </span>
                    );
                  })()}
                </div>

                <div className="flex-1 w-full">
                  <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                    <div>
                      <h3 className="font-serif text-2xl text-neutral-800 leading-tight">{selectedOrder.itemName}</h3>
                      <p className="text-xs uppercase tracking-wider text-neutral-400 font-semibold mt-1">
                        {selectedOrder.collectionName} Collection
                      </p>
                    </div>
                    <div className="text-left sm:text-right">
                      <p className="font-serif text-2xl italic text-neutral-800">${selectedOrder.total.toFixed(2)}</p>
                      <p className="text-xs text-neutral-400 mt-0.5">{selectedOrder.quantity} item(s)</p>
                    </div>
                  </div>

                  {/* Spec Grid */}
                  <div className="grid grid-cols-2 gap-4 mt-6 p-4 bg-neutral-50 rounded-xl border border-neutral-100 text-xs">
                    <div>
                      <p className="text-[10px] uppercase font-bold tracking-wider text-neutral-450">Color Selection</p>
                      <p className="text-sm font-semibold text-neutral-700 capitalize mt-0.5">{selectedOrder.color || "None"}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold tracking-wider text-neutral-450">Quantity Ordered</p>
                      <p className="text-sm font-semibold text-neutral-700 mt-0.5">{selectedOrder.quantity} unit(s)</p>
                    </div>
                    {selectedOrder.size && (
                      <div>
                        <p className="text-[10px] uppercase font-bold tracking-wider text-neutral-450">Size</p>
                        <p className="text-sm font-semibold text-neutral-700 uppercase mt-0.5">{selectedOrder.size}</p>
                      </div>
                    )}
                    <div>
                      <p className="text-[10px] uppercase font-bold tracking-wider text-neutral-450">Unit Cost</p>
                      <p className="text-sm font-semibold text-neutral-700 mt-0.5">${selectedOrder.unitPrice.toFixed(2)}</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Progress Timeline Tracker */}
              <div className="border border-neutral-200/60 rounded-2xl p-6 bg-white shadow-sm space-y-6">
                <div className="flex justify-between items-center">
                  <h4 className="text-[10px] font-bold uppercase tracking-[0.25em] text-neutral-400">Order Progress</h4>
                  <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold border tracking-wider uppercase ${getStatusColor(selectedOrder.status)}`}>
                    {getStatusIcon(selectedOrder.status)}
                    {getStatusLabel(selectedOrder.status)}
                  </span>
                </div>

                <div className="relative flex justify-between items-center gap-4 py-4">
                  {/* Connection Line */}
                  <div className="absolute top-[28px] left-8 right-8 h-[2px] bg-neutral-100 -z-10" />
                  <div 
                    className="absolute top-[28px] left-8 h-[2px] bg-[hsl(var(--primary))] -z-10 transition-all duration-500 ease-in-out" 
                    style={{ 
                      width: `${Math.max(0, (getOrderProgressIndex(selectedOrder.status) / (ORDER_PROGRESS_STEPS.length - 1)) * 90)}%` 
                    }} 
                  />

                  {ORDER_PROGRESS_STEPS.map((step, index) => {
                    const activeIndex = getOrderProgressIndex(selectedOrder.status);
                    const isDone = activeIndex >= index;
                    const isCurrent = activeIndex === index;
                    return (
                      <div key={step.key} className="flex flex-col items-center gap-2 flex-1 text-center">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300 border-2 ${
                          isDone 
                            ? "bg-[hsl(var(--primary))] border-[hsl(var(--primary))] text-white shadow-lg shadow-[hsl(var(--primary))]/20" 
                            : "bg-white border-neutral-200 text-neutral-400"
                        } ${isCurrent ? "ring-4 ring-[hsl(var(--primary))]/10 scale-110" : ""}`}>
                          {isDone ? (
                            <CheckCircle2 className="w-4 h-4 stroke-[3]" />
                          ) : (
                            <span className="text-xs font-bold font-mono">{index + 1}</span>
                          )}
                        </div>
                        <span className={`text-[9px] sm:text-[10px] uppercase font-bold tracking-wider mt-1 transition-colors ${
                          isCurrent ? "text-neutral-800" : isDone ? "text-neutral-500" : "text-neutral-400"
                        }`}>
                          {step.label.replace("confirmed", "").replace("shipment", "").trim()}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-between items-center text-xs text-neutral-400 border-t border-neutral-100 pt-4">
                  <span>Placed: {formatOrderDateTime(selectedOrder.createdAt)}</span>
                  <span className="font-mono text-[9px]">ID: {selectedOrder.id}</span>
                </div>
              </div>

              {/* Shipping and Delivery Details */}
              <div className="grid md:grid-cols-2 gap-6">
                {/* Destination */}
                <div className="border border-neutral-200/60 rounded-2xl p-6 bg-white shadow-sm space-y-4">
                  <h4 className="text-[10px] font-bold uppercase tracking-[0.25em] text-neutral-400">Destination</h4>
                  <div className="text-sm space-y-2">
                    <p className="font-bold text-neutral-800">{selectedOrder.deliveryDetails.fullName}</p>
                    <div className="text-neutral-500 font-serif italic leading-relaxed text-sm">
                      {selectedOrder.deliveryDetails.address}<br />
                      {selectedOrder.deliveryDetails.city}, {selectedOrder.deliveryDetails.state} {selectedOrder.deliveryDetails.postalCode}<br />
                      {selectedOrder.deliveryDetails.country}
                    </div>
                    <div className="pt-3 border-t border-neutral-100 flex flex-col gap-1.5 text-xs text-neutral-450">
                      <span className="flex items-center gap-2"><Mail className="w-3.5 h-3.5 text-neutral-400" /> {selectedOrder.deliveryDetails.email}</span>
                      <span className="flex items-center gap-2"><Phone className="w-3.5 h-3.5 text-neutral-400" /> {selectedOrder.deliveryDetails.phone}</span>
                    </div>
                  </div>
                </div>

                {/* Logistics */}
                <div className="border border-neutral-200/60 rounded-2xl p-6 bg-white shadow-sm space-y-4 flex flex-col justify-between">
                  <div className="space-y-4 w-full">
                    <h4 className="text-[10px] font-bold uppercase tracking-[0.25em] text-neutral-400">Logistics Tracking</h4>
                    {selectedOrder.redspeed?.waybillNumber ? (
                      <div className="p-4 bg-neutral-50 rounded-xl border border-neutral-200/40 space-y-2">
                        <span className="text-[9px] text-neutral-400 uppercase font-mono tracking-wider">Waybill Number</span>
                        <p className="font-mono text-base text-[hsl(var(--primary))] font-bold tracking-tight">{selectedOrder.redspeed.waybillNumber}</p>
                        {selectedOrder.redspeed?.trackingStatus && (
                          <div className="flex items-start gap-2 pt-2 border-t border-neutral-200/50">
                            <Truck className="w-3.5 h-3.5 text-neutral-400 mt-0.5 flex-shrink-0" />
                            <p className="text-xs text-neutral-600 font-medium">{selectedOrder.redspeed.trackingStatus}</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="py-8 px-4 bg-neutral-50 rounded-xl border border-dashed border-neutral-200 text-center flex flex-col items-center justify-center">
                        <Truck className="w-7 h-7 text-neutral-300 mb-2" />
                        <p className="text-xs text-neutral-450 italic leading-relaxed">Logistics tracking info will be loaded once processed by shipping.</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Invoice Breakdown */}
              <div className="invoice-box border rounded-2xl p-6 space-y-4">
                <h4 className="text-[10px] font-bold uppercase tracking-[0.25em] muted">Invoice Breakdown</h4>
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between">
                    <span className="muted font-serif italic">Subtotal ({selectedOrder.quantity} item(s))</span>
                    <span className="amount font-semibold">${(selectedOrder.unitPrice * selectedOrder.quantity).toFixed(2)}</span>
                  </div>
                  {typeof selectedOrder.redspeed?.deliveryFee === "number" && (
                    <div className="flex justify-between">
                      <span className="muted font-serif italic">Shipping & Handling</span>
                      <span className="amount font-semibold">${selectedOrder.redspeed.deliveryFee.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="pt-3 border-t border-neutral-200 flex justify-between items-baseline">
                    <span className="text-base font-serif font-bold total-label">Total Amount</span>
                    <span className="amount text-2xl font-bold font-serif italic">${selectedOrder.total.toFixed(2)}</span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      <Footer />
    </div>
  );
}
