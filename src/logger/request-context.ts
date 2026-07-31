import { AsyncLocalStorage } from "node:async_hooks";

interface RequestContextValue {
  requestId: string;
}

const requestContext = new AsyncLocalStorage<RequestContextValue>();

export function runWithRequestId(
  requestId: string,
  callback: () => void,
): void {
  requestContext.run({ requestId }, callback);
}

export function getRequestId(): string | undefined {
  return requestContext.getStore()?.requestId;
}