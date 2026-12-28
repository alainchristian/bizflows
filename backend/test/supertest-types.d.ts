declare module 'supertest/types' {
  export type App = Parameters<typeof import('supertest').default>[0];
}
