export const $ = (id: string) => document.getElementById(id) as HTMLElement;

export function updateTimerHud(t: number, hide = false): void {
  const el = $('hudTimer');
  if (hide) {
    el.innerHTML = '';
    return;
  }
  const m = Math.floor(Math.max(t, 0) / 60);
  const s = Math.max(t, 0) % 60;
  el.innerHTML = 'LOCKDOWN <span class="' + (t <= 15 ? 'warn' : 'amber') + '">' + m + ':' + String(s).padStart(2, '0') + '</span>';
}

export function updateUnitsHud(n: number): void {
  $('hudUnits').innerHTML = 'ARIA UNITS: <b>' + n + '</b>';
}

let buffHideTimer: ReturnType<typeof setTimeout> | null = null;
export function updateBuffHud(ms: number, isStillActive?: () => boolean): void {
  const el = $('hudBuff');
  if (ms <= 0) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = '<span class="amber">SPEED BOOST</span>';
  if (buffHideTimer) clearTimeout(buffHideTimer);
  buffHideTimer = setTimeout(() => {
    if (!isStillActive || !isStillActive()) el.innerHTML = '';
  }, ms + 50);
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
export function toast(msg: string): void {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

export function setProximity(near: boolean, warnText: string): void {
  $('proximityFlash').classList.toggle('near', near);
  $('hudWarn').textContent = warnText;
}

export function clearProximity(): void {
  $('proximityFlash').classList.remove('near');
  $('hudWarn').textContent = '';
}
