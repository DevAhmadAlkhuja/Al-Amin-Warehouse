import { useEffect } from 'react';
import { readItemQr } from '../../../shared/item-workflows';

import { readLocationQr } from '../../../shared/room';

export function useItemScanner(open: (id: string) => void, openLocation: (id: string) => void) {
  useEffect(() => {
    let buffer = '';
    let previous = 0;
    function scan(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat ||
          (event.target instanceof HTMLElement &&
            (event.target.isContentEditable || event.target.closest('input, textarea, select, dialog')))) {
        buffer = '';
        return;
      }
      const now = performance.now();
      if (now - previous > 155) buffer = '';
      previous = now;
      if (event.key === 'Enter') {
        const id = readItemQr(buffer);
        const location = readLocationQr(buffer);
        buffer = '';
        if (id) {
          event.preventDefault();
          open(id);
        } else if (location) {
          event.preventDefault();
          openLocation(location);
        }
      } else if (event.key.length === 1) {
        buffer = (buffer + event.key).slice(-1600);
      } else if (event.key !== 'Shift') {
        buffer = '';
      }
    }
    window.addEventListener('keydown', scan);
    return () => window.removeEventListener('keydown', scan);
  }, [open, openLocation]);
}
