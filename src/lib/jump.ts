import { create } from 'zustand';
/** The jump box: one place to go anywhere from the keyboard. */
export const useJump = create<{ open: boolean }>(() => ({ open: false }));
export const jump = (open = true) => useJump.setState({ open });
