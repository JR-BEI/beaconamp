// Renamed skin ids. A host whose visitors stored a skin under an id this package no longer uses
// registers old id → current id here, so their pick never resets. Call setSkinAliases() wherever
// the host reads skins: in the module that renders bootstrapScript() on the server, and in the
// client module that mounts the player. The public app has none.
let aliases = Object.freeze({});

export const skinAliases = () => aliases;

export function setSkinAliases(map) {
  const out = {};
  for (const [from, to] of Object.entries(map || {})) {
    if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(from) || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(to) || from === to) {
      throw new TypeError(`setSkinAliases: "${from}" → "${to}" is not a pair of skin ids`);
    }
    out[from] = to;
  }
  aliases = Object.freeze(out);
}

export const currentSkinId = (id) => (typeof id === 'string' && Object.hasOwn(aliases, id) ? aliases[id] : id);
