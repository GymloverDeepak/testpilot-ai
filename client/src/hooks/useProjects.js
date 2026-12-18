import { useCallback, useEffect, useState } from 'react';
import { getProject, listProjects } from '../services/project.service.js';
import { getErrorMessage, getStatus } from '../services/apiErrors.js';

/**
 * Loads data with an async function and tracks { data, loading, error }.
 * `reload()` fetches again. Ignores results that arrive after unmount or
 * after a newer request.
 */
function useApiData(loader, deps) {
  const [state, setState] = useState({ data: null, loading: true, error: null, status: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setState((prev) => ({ ...prev, loading: true, error: null }));
    loader()
      .then((data) => active && setState({ data, loading: false, error: null, status: 200 }))
      .catch((error) => active && setState({ data: null, loading: false, error: getErrorMessage(error), status: getStatus(error) }));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...state, reload };
}

/** All saved projects: { projects, loading, error, reload }. */
export function useProjects() {
  const { data, ...rest } = useApiData(listProjects, []);
  return { projects: data || [], ...rest };
}

/** One project by id: { project, loading, error, notFound, reload }. */
export function useProject(id) {
  const { data, status, ...rest } = useApiData(() => getProject(id), [id]);
  return { project: data, notFound: status === 404 || status === 400, ...rest };
}
