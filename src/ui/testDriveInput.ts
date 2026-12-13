export type TestDriveControl = 'left' | 'right' | 'gas' | 'brake' | 'handbrake';
export const TEST_DRIVE_KEYS: Record<string, TestDriveControl> = {
  KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'handbrake',
};

/** Keep independent sources: releasing one finger/key must not release another. */
export class TestDriveInput {
  private pointers = new Map<number, TestDriveControl>();
  private keys = new Set<string>();
  pointerDown(id: number, control: TestDriveControl) { if (Number.isSafeInteger(id)) this.pointers.set(id, control); }
  pointerUp(id: number) { this.pointers.delete(id); }
  keyDown(code: string) { if (TEST_DRIVE_KEYS[code]) this.keys.add(code); }
  keyUp(code: string) { this.keys.delete(code); }
  has(control: TestDriveControl) {
    return [...this.pointers.values()].includes(control) || [...this.keys].some((code) => TEST_DRIVE_KEYS[code] === control);
  }
  clear() { this.pointers.clear(); this.keys.clear(); }
}
