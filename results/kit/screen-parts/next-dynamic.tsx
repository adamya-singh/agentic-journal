// next/dynamic for a page the screen door bundles (results/kit/screen.ts): the component loads when first drawn,
// with the page's own loading view meanwhile, as `ssr: false` does in the browser.
import * as React from 'react';

type Loaded = React.ComponentType<Record<string, unknown>> | { default: React.ComponentType<Record<string, unknown>> };
type Options = { loading?: React.ComponentType<{ isLoading?: boolean }>; ssr?: boolean };

export default function dynamic(load: () => Promise<Loaded>, options: Options = {}) {
  const Lazy = React.lazy(() => load().then((loaded) => ({
    default: typeof loaded === 'object' && loaded !== null && 'default' in loaded ? loaded.default : loaded as React.ComponentType<Record<string, unknown>>,
  })));
  const Loading = options.loading;
  return function Dynamic(props: Record<string, unknown>) {
    return (
      <React.Suspense fallback={Loading ? <Loading isLoading /> : null}>
        <Lazy {...props} />
      </React.Suspense>
    );
  };
}
