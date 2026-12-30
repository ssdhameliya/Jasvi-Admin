import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../api/httpClient';

/**
 * Matches server MasterDtos.ValuesResponse(List<String> values) from
 * GET /api/master/lookups/values/category/{code}.
 */
export function useLookupValues(categoryCode: string) {
  return useQuery({
    queryKey: ['lookup', 'values', categoryCode],
    enabled: Boolean(categoryCode),
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<{ values?: string[] } | string[]>(
        `/api/master/lookups/values/category/${encodeURIComponent(categoryCode)}`,
        { signal }
      );
      if (Array.isArray(res.data)) return res.data.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
      return (res.data?.values ?? []).filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    },
  });
}

export function useReferenceFormats() {
  return useQuery({
    queryKey: ['reference-formats'],
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<Record<string, unknown>>('/api/master/reference-formats', { signal });
      return res.data;
    },
  });
}
