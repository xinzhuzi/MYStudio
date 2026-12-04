// Pure derivation shared by the resident row, popovers, and context menu.
export function runningSignalOf(payload) {
  const value = payload.key === "storyboard" ? payload.imageBatchRunning
    : payload.key === "remotionProduction" ? payload.h3VideoBatchRunning : undefined;
  if (typeof value === "boolean") return value;
  return undefined;
}

export function resolveStageSurfaces(payload) {
  const { own = [], actions = [] } = payload;
  const running = runningSignalOf(payload);
  const combined = [...own, ...actions];
  const resident = [];
  const more = [];
  const context = [];
  const stops = [];
  for (let index = 0; index < combined.length; index++) {
    const source = combined[index];
    const action = source.toggle ? { ...source, checked: Boolean(payload[source.toggle]) } : source;
    const stop = action.stop === true || action.kind.endsWith("-stop");
    if (stop) {
      if (running !== false) context.push(action);
      if (running === undefined) more.push(action);
      if (running === true) stops.push(action);
      continue;
    }
    context.push(action);
    if (action.more) {
      more.push(action);
      continue;
    }
    if (action.group) {
      const items = [action];
      while (index + 1 < combined.length) {
        const next = combined[index + 1];
        if (next.group !== action.group || next.kind !== action.kind || next.more || next.stop || next.kind.endsWith("-stop")) break;
        items.push(next);
        context.push(next);
        index++;
      }
      resident.push({
        ...action, label: action.group, title: "点开选档位",
        disabled: items.every((item) => Boolean(item.disabled)), items,
      });
    } else {
      resident.push(action);
    }
  }
  for (const stop of stops) {
    const replaced = stop.replaces || stop.kind.slice(0, -5);
    const index = resident.findIndex((action) => action.kind === replaced);
    if (index >= 0) resident.splice(index, 1, stop);
    else resident.push(stop);
  }
  return { resident, more, context };
}

export function popoverItemsOf(surfaces, kind) {
  const actions = kind === "tier"
    ? surfaces.resident.flatMap((action) => action.items || [])
    : surfaces.more;
  return actions.map((action) => ({
    action, text: action.label, disabled: Boolean(action.disabled),
    note: action.toggle ? (action.checked ? "0" : "1") : action.noteKey || "",
    checked: action.toggle ? action.checked : undefined,
  }));
}
