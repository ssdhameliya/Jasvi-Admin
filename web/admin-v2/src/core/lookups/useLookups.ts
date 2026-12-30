import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../api/httpClient';

export interface LookupValue {
  code: string;
  label: string;
  active: boolean;
  sortOrder?: number;
}

export function useLookupValues(categoryCode: string) {
  return useQuery({
    queryKey: ['lookup', categoryCode],
    enabled: Boolean(categoryCode),
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<LookupValue[]>(
        `/api/master/lookups/values/category/${encodeURIComponent(categoryCode)}`,
        { signal }
      );
      return res.data;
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
