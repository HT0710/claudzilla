declare module 'claude-code' {
  interface EngineInterface {
    chamberlain: { open: (path?: string) => Promise<void> }
    primer: { open: (opts?: { topic?: string }) => Promise<void> }
  }
  interface PluginState {
    primer: { tocTop: number; bodyTop: number; split: number }
  }
}

export {}
