// Type-only: tests under src import shared edge-function files that use Deno's
// 'npm:luxon@3.7.2' specifier. vitest.config.ts aliases it to 'luxon' at run time;
// this gives the type checker the same mapping. No runtime effect.
declare module 'npm:luxon@3.7.2' {
  export * from 'luxon';
}
