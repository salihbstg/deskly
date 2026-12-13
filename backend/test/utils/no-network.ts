import http from 'node:http';
import https from 'node:https';

/** E2E testleri dış ağa çıkamaz: yalnızca yerel adresler açıktır. */
const LOCAL = ['localhost', '127.0.0.1', '::1', '[::1]', '::'];

const hostOf = (target: unknown): string => {
  if (typeof target === 'string') return new URL(target).hostname;
  if (target instanceof URL) return target.hostname;
  const options = (target ?? {}) as { hostname?: string; host?: string };
  return options.hostname ?? options.host?.split(':')[0] ?? 'localhost';
};
const assertLocal = (target: unknown) => {
  const host = hostOf(target);
  if (!LOCAL.includes(host)) {
    throw new Error(`Testte dış ağ erişimi engellendi: ${host}`);
  }
};

for (const transport of [http, https]) {
  for (const method of ['request', 'get'] as const) {
    const original = transport[method] as (...args: unknown[]) => unknown;
    (transport as unknown as Record<string, unknown>)[method] = (
      ...args: unknown[]
    ) => {
      assertLocal(args[0]);
      return original.apply(transport, args);
    };
  }
}

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  assertLocal(input instanceof Request ? input.url : input);
  return realFetch(input, init);
};
