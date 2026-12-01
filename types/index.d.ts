export type Used = number

declare module 'claude-code' {
  interface PluginState {
    'matrix-fade': { used: Used }
  }
}
