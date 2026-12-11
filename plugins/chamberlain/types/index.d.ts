declare module 'claude-code' {
  interface EngineInterface {
    chamberlain: { open: (path?: string) => Promise<void> }
  }
}

export {}
