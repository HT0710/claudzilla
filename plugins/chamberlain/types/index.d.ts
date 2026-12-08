declare module 'claude-code' {
  interface EngineInterface {
    chamberlain: { open: () => Promise<void> }
  }
}

export {}
