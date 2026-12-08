import { boot } from './app.mjs?v=public8';
import { makePagesFetch } from './pages_transport.mjs?v=public8';

boot(makePagesFetch({
  base: new URL('../../', import.meta.url),
  nativeFetch: globalThis.fetch.bind(globalThis),
  getStorage: () => globalThis.localStorage,
  getLegacyStorage: () => globalThis.sessionStorage,
  getLocks: () => globalThis.navigator?.locks,
}));
