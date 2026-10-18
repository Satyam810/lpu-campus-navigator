// Synthetic fixture: a core file that WRONGLY imports React.
import { useState } from 'react';
export const leak = useState;
