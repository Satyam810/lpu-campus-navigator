// Synthetic fixture: a core file that WRONGLY imports UI code.
import { button } from '../ui/button';
export const leak = button;
