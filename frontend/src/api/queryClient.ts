import {
  MutationCache,
  QueryCache,
  QueryClient,
  type QueryClientConfig,
} from "@tanstack/react-query";

import { ApiError } from "./client";
import { queryKeys } from "./queries";

/**
 * If any request says "not signed in" (the session was ended on another device,
 * say), mark the user as signed out. The route guard then sends her to sign in.
 */
export function createQueryClient(config: QueryClientConfig = {}): QueryClient {
  const handleError = (error: Error) => {
    if (error instanceof ApiError && error.code === "not_authenticated") {
      queryClient.setQueryData(queryKeys.currentUser, null);
    }
  };
  const queryClient = new QueryClient({
    ...config,
    queryCache: new QueryCache({ onError: handleError }),
    mutationCache: new MutationCache({ onError: handleError }),
  });
  return queryClient;
}
