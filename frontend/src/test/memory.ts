/** Whether what a page has let go of can be collected: for tests that count what a component still holds. */

import v8 from 'node:v8';
import vm from 'node:vm';

v8.setFlagsFromString('--expose_gc');
const gc = vm.runInNewContext('gc') as () => void;

// The page's own code is not compiled for WeakRef; Node has it.
export interface Weak { deref(): object | undefined }
export const weak = (it: object): Weak => new (globalThis as unknown as { WeakRef: new (it: object) => Weak }).WeakRef(it);

/** Collect garbage, a few times with a pause between: what a promise or a timer holds goes only then. */
export async function collect(): Promise<void> {
  for (let i = 0; i < 4; i++) { await new Promise((done) => { setTimeout(done, 30); }); gc(); }
}
