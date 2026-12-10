// next/navigation for a page the screen door bundles (results/kit/screen.ts): the hooks read the browser's own
// location, and a router move is a page load, which the door serves as Next would.
import * as React from 'react';

const subscribe = (changed: () => void) => {
  window.addEventListener('popstate', changed);
  return () => window.removeEventListener('popstate', changed);
};

export function usePathname(): string {
  return React.useSyncExternalStore(subscribe, () => window.location.pathname, () => '/');
}

export function useSearchParams(): URLSearchParams {
  const search = React.useSyncExternalStore(subscribe, () => window.location.search, () => '');
  return React.useMemo(() => new URLSearchParams(search), [search]);
}

export function useParams(): Record<string, string> {
  return {};
}

export function useRouter() {
  return React.useMemo(() => ({
    push: (href: string) => window.location.assign(href),
    replace: (href: string) => window.location.replace(href),
    back: () => window.history.back(),
    forward: () => window.history.forward(),
    refresh: () => undefined,
    prefetch: () => undefined,
  }), []);
}

export function redirect(href: string): never {
  window.location.replace(href);
  throw new Error(`redirect to ${href}`);
}

export function notFound(): never {
  throw new Error('not found');
}

export const ReadonlyURLSearchParams = URLSearchParams;
