import { useEffect } from 'react';
import { APP_NAME } from '../utils/constants.js';

/** Sets the browser tab title to "<title> · TestPilot AI". */
export default function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
}
