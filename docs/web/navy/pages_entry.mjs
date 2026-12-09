import { boot, currentShell } from './app.mjs?v=public24';
import { makePagesFetch } from './pages_transport.mjs?v=public24';

export { currentShell };
if (typeof document !== 'undefined') boot({
  openTransport: () => makePagesFetch({
    base: new URL('../../', import.meta.url),
    nativeFetch: globalThis.fetch.bind(globalThis),
    getStorage: () => globalThis.localStorage,
    getLegacyStorage: () => globalThis.sessionStorage,
    getLocks: () => globalThis.navigator?.locks,
  }),
});
