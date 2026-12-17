// //offline/network.ts

import { useConnectivity } from "../components/connectivity/ConnectivityContext";

export function useIsOnline(): boolean | null {
  const { initialized, isOnline } = useConnectivity();

  if (!initialized) {
    return null;
  }

  return isOnline;
}
