import { useEffect, useRef } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { resolveWorkspaceAlias } from './legacyDestination';
export { LEGACY_REDIRECTS } from './legacyDestination';

/** 记一次命中：失败就算了，埋点不能影响跳转。 */
function recordHit(from: string) {
  try {
    const body = JSON.stringify({ path: from });
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      if (navigator.sendBeacon('/api/legacy-hit', new Blob([body], { type: 'application/json' }))) return;
    }
    void fetch('/api/legacy-hit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* 埋点是旁路 */
  }
}

/** Update history outside the preserved workspace panel. The canonical page
 * remains mounted even if a user follows an old bookmark for the same tab. */
export function LegacyRedirectRoute() {
  const location=useLocation();
  const alias=resolveWorkspaceAlias(location.pathname,location.search,location.hash);
  const from=alias?.tracked;
  const recorded=useRef('');
  useEffect(()=>{
    if(from && recorded.current!==location.key){recorded.current=location.key;recordHit(from);}
  },[from,location.key]);
  return alias ? <Navigate to={alias.href} state={location.state} replace /> : null;
}
