export function format(delta: string, state: object, opts: { width: number; full: boolean; final: boolean }): { text: string; state: object }
export function restore(text: string): string
export function frame(text: string, full: boolean): string
