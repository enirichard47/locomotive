import { useQuery } from "@tanstack/react-query";
import { getAllCollections, getCollectionBySlug } from "@/lib/storefront";

// Matches the server's collections cache TTL (server/routes/collections.ts)
// so the client doesn't refetch more often than the server data can change.
const COLLECTIONS_STALE_TIME_MS = 1000 * 60;

export const useCollections = () => {
  return useQuery({
    queryKey: ["collections"],
    queryFn: getAllCollections,
    staleTime: COLLECTIONS_STALE_TIME_MS,
    gcTime: 1000 * 60 * 5, // Keep in cache for 5 min
  });
};

export const useCollectionBySlug = (slug?: string) => {
  return useQuery({
    queryKey: ["collection", slug],
    queryFn: () => getCollectionBySlug(slug!),
    enabled: !!slug,
    staleTime: COLLECTIONS_STALE_TIME_MS,
    gcTime: 1000 * 60 * 5, // Keep in cache for 5 min
  });
};
