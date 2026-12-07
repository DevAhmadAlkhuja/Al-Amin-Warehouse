import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

export function useConnectorsById(ids: (string | undefined)[]) {
  const keys = [...new Set(ids.filter(id => id !== undefined))].sort();
  const { data } = useQuery({ queryKey: ['connector-details', keys], enabled: Boolean(keys.length),
    queryFn: () => window.api.connectors.lookup(keys) });
  return useMemo(() => new Map(data?.map(connector => [connector.id, connector])), [data]);
}
