import { boot } from './app.mjs?v=public3';
import { makePagesFetch } from './pages_transport.mjs?v=public1';

boot(makePagesFetch({
  base: new URL('../../', import.meta.url),
  nativeFetch: globalThis.fetch.bind(globalThis),
  getStorage: () => globalThis.sessionStorage,
}));
